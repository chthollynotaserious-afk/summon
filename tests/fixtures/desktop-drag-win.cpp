// Standalone test source. Shell supplies an IDataObject for one synthetic
// filesystem item. Only the normal Windows OLE drop path reaches Summon.
#include <windows.h>
#include <shlobj.h>

static IDataObject *item;

struct Source final : IDropSource {
    ULONG refs = 1;
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void **out) override {
        if (!out) return E_POINTER;
        *out = nullptr;
        if (id != IID_IUnknown && id != IID_IDropSource) return E_NOINTERFACE;
        *out = static_cast<IDropSource *>(this);
        AddRef();
        return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return ++refs; }
    ULONG STDMETHODCALLTYPE Release() override {
        ULONG n = --refs;
        if (!n) delete this;
        return n;
    }
    HRESULT STDMETHODCALLTYPE QueryContinueDrag(BOOL escape, DWORD keys) override {
        if (escape) return DRAGDROP_S_CANCEL;
        return (keys & MK_LBUTTON) ? S_OK : DRAGDROP_S_DROP;
    }
    HRESULT STDMETHODCALLTYPE GiveFeedback(DWORD) override {
        return DRAGDROP_S_USEDEFAULTCURSORS;
    }
};

static LRESULT CALLBACK event(HWND wnd, UINT msg, WPARAM w, LPARAM l) {
    if (msg == WM_LBUTTONDOWN) {
        auto *source = new Source;
        DWORD result = DROPEFFECT_NONE;
        HRESULT status = DoDragDrop(item, source, DROPEFFECT_COPY, &result);
        source->Release();
        PostQuitMessage(status == DRAGDROP_S_DROP && result == DROPEFFECT_COPY ? 0 : 1);
        return 0;
    }
    if (msg == WM_TIMER || msg == WM_CLOSE) {
        PostQuitMessage(3);
        return 0;
    }
    return DefWindowProcW(wnd, msg, w, l);
}

int wmain(int argc, wchar_t **argv) {
    if (argc != 2 || FAILED(OleInitialize(nullptr))) return 2;
    PIDLIST_ABSOLUTE path = nullptr;
    IShellFolder *parent = nullptr;
    PCUITEMID_CHILD child = nullptr;
    if (FAILED(SHParseDisplayName(argv[1], nullptr, &path, 0, nullptr)) ||
        FAILED(SHBindToParent(path, IID_PPV_ARGS(&parent), &child)) ||
        FAILED(parent->GetUIObjectOf(nullptr, 1, &child, IID_IDataObject, nullptr,
                                    reinterpret_cast<void **>(&item)))) return 4;
    WNDCLASSW wc{};
    wc.lpfnWndProc = event;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = L"SummonOleFixture";
    wc.hbrBackground = GetSysColorBrush(COLOR_WINDOW);
    if (!RegisterClassW(&wc)) return 5;
    HWND window = CreateWindowExW(WS_EX_TOPMOST, wc.lpszClassName, L"Summon OLE fixture",
        WS_POPUP | WS_VISIBLE, 1300, 175, 155, 80, nullptr, nullptr, wc.hInstance, nullptr);
    if (!window || !SetTimer(window, 1, 10000, nullptr)) return 6;
    MSG message{};
    while (GetMessageW(&message, nullptr, 0, 0) > 0) DispatchMessageW(&message);
    DestroyWindow(window);
    item->Release();
    parent->Release();
    CoTaskMemFree(path);
    OleUninitialize();
    return static_cast<int>(message.wParam);
}
