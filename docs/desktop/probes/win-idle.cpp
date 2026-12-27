#include <windows.h>
int WINAPI WinMain(HINSTANCE a,HINSTANCE,LPSTR,int) {
  HWND w=CreateWindowExW(0,L"STATIC",L"Summon Windows Idle",WS_OVERLAPPEDWINDOW|WS_VISIBLE,40,40,500,220,0,0,a,0);
  if(!w)return 1;
  MSG msg;
  while (IsWindow(w)&&GetMessageW(&msg,0,0,0)>0){TranslateMessage(&msg);DispatchMessageW(&msg);}
  return 0;
}
