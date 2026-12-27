// Test-only XDND source. Qt is neither linked to nor shipped with Summon.
#include <QDrag>
#include <QGuiApplication>
#include <QMimeData>
#include <QMouseEvent>
#include <QTimer>
#include <QUrl>
#include <QWindow>

struct Source final : QWindow {
    void mousePressEvent(QMouseEvent *event) override {
        if (event->button() != Qt::LeftButton) return;
        QDrag drag(this);
        auto data = new QMimeData;
        data->setUrls({QUrl::fromLocalFile(QCoreApplication::arguments().at(1))});
        drag.setMimeData(data);
        QCoreApplication::exit(drag.exec(Qt::CopyAction) == Qt::CopyAction ? 0 : 1);
    }
};

int main(int argc, char **argv) {
    QGuiApplication app(argc, argv);
    if (argc != 2) return 2;
    Source src;
    src.setGeometry(1300, 175, 155, 80);
    src.setTitle("Summon XDND fixture");
    src.show();
    QTimer::singleShot(10000, [] { QCoreApplication::exit(3); });
    return app.exec();
}
