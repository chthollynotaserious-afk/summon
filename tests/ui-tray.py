"""Exercise the real Linux tray over a private D-Bus with a minimal test watcher."""
import asyncio
import os
import subprocess as sp
import sys
import tempfile
from pathlib import Path

from dbus_next.aio import MessageBus
from dbus_next.constants import PropertyAccess
from dbus_next.service import ServiceInterface, dbus_property, method
import psutil


class Watcher(ServiceInterface):
    def __init__(self):
        super().__init__('org.kde.StatusNotifierWatcher')
        self.registered=asyncio.get_running_loop().create_future()

    @method()
    def RegisterStatusNotifierItem(self, name:'s'):
        if not self.registered.done():
            self.registered.set_result(name)

    @dbus_property(access=PropertyAccess.READ)
    def IsStatusNotifierHostRegistered(self)->'b':
        return True


def x(*args):
    return sp.check_output(['xdotool',*map(str,args)],text=True,timeout=5).strip()


async def main():
    bus=await MessageBus().connect()
    watcher=Watcher()
    bus.export('/StatusNotifierWatcher',watcher)
    await bus.request_name(watcher.name)
    with tempfile.TemporaryDirectory() as home:
        env={k:v for k,v in os.environ.items() if not k.startswith('SUMMON_')}
        env.update(HOME=home,SLINT_SCALE_FACTOR='1')
        app=Path(os.environ.get('SUMMON_PACKAGE_ROOT',Path(__file__).resolve().parents[1]))
        args=[app/'Summon'] if os.environ.get('SUMMON_PACKAGE_ROOT') else ['node','scripts/desktop.cjs','--demo']
        proc=await asyncio.create_subprocess_exec(*args,cwd=app,env=env)
        assert await asyncio.wait_for(proc.wait(),20)==0
        wid=await asyncio.to_thread(x,'search','--sync','--onlyvisible','--name','^Summon$')
        gui=psutil.Process(int(x('getwindowpid',wid)))
        host=gui.parent()
        try:
            name=await asyncio.wait_for(watcher.registered,5)
            path='/StatusNotifierItem'
            desc=await bus.introspect(name,path)
            tray=bus.get_proxy_object(name,path,desc).get_interface('org.kde.StatusNotifierItem')
            assert await tray.get_title()=='Summon'
            assert await tray.get_icon_pixmap()

            async def click(a,b):
                x('mousemove','--window',wid,a,b,'click',1)
                await asyncio.sleep(.32)

            await click(904,33)
            await click(904,296)
            await click(530,367)
            assert sp.run(['xdotool','search','--onlyvisible','--name','^Summon$'],stdout=sp.DEVNULL).returncode==1
            await tray.call_activate(0,0)
            await asyncio.sleep(.45)
            assert x('search','--onlyvisible','--name','^Summon$')==wid
            assert int(x('getwindowpid',wid))==gui.pid
            print('PASS real native tray published its icon and restored the original window via a test SNI watcher')
            if '--wm-close' in sys.argv:
                from Xlib import display, protocol, X
                desktop=display.Display()
                win=desktop.create_resource_object('window',int(wid))
                event=protocol.event.ClientMessage(window=win,client_type=desktop.intern_atom('WM_PROTOCOLS'),
                    data=(32,[desktop.intern_atom('WM_DELETE_WINDOW'),X.CurrentTime,0,0,0]))
                win.send_event(event)
                desktop.sync()
                desktop.close()
                await asyncio.sleep(.45)
                assert sp.run(['xdotool','search','--onlyvisible','--name','^Summon$'],stdout=sp.DEVNULL).returncode==1
                assert gui.is_running() and host.is_running()
                await tray.call_activate(0,0)
                await asyncio.sleep(.45)
                assert x('search','--onlyvisible','--name','^Summon$')==wid
                print('PASS window-manager close request hides the window, tray restores it with the same PID')
            await click(904,33)
            await click(904,296)
            await click(532,461)
            await click(758,488)
            assert not gui.is_running()
        finally:
            for child in (gui,host):
                if child.is_running() and child.status()!=psutil.STATUS_ZOMBIE:
                    child.terminate()
            bus.disconnect()


asyncio.run(main())
