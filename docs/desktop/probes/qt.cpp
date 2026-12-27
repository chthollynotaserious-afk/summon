#include <QGuiApplication>
#include <QQmlApplicationEngine>
int main(int argc, char **argv) {
    QGuiApplication app(argc,argv);
    QQmlApplicationEngine engine;
    engine.loadData(R"(
import QtQuick
import QtQuick.Window
Window {
    title: "Summon Qt Test"
    width: 500
    height: 220
    visible: true
    Text { x: 20; y: 25; text: "召唤 · 输入与回执测试"; font.pixelSize: 22 }
    Rectangle {
        x: 20; y: 86; width: 460; height: 40; border.color:"grey"; radius:5
        TextInput { anchors.fill:parent; anchors.margins:6; font.pixelSize:18; focus:true }
    }
    Text { x: 20; y: 160; text:"发送" }
}
)");
    return engine.rootObjects().isEmpty()?2:app.exec();
}
