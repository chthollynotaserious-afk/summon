"""Decode ONE in-memory document; no paths, commands or credentials from callers."""
import io
import json
import os
import sys
import zipfile
import logging

logging.disable(logging.CRITICAL)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(__file__)), 'runtime', 'documents'))
os.environ['OPENPYXL_LXML'] = 'False'
os.environ['OPENPYXL_DEFUSEDXML'] = 'True'
# Libraries receive only stdin and runtime-local dependencies. Block attempts
# to follow external document links, execute programs or write on import.
runtime = os.path.realpath(sys.path[0] + os.sep + '..')


def restrict(event, args):
    if event == 'open':
        name, mode, flags = args
        if isinstance(name, int):
            return
        if flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND):
            raise PermissionError()
        if not os.path.realpath(os.fsdecode(name)).startswith(runtime + os.sep):
            raise PermissionError()
    if event.startswith(('socket.connect', 'socket.getaddrinfo', 'subprocess.', 'os.system',
                         'os.startfile', 'os.remove', 'os.mkdir', 'os.rename')):
        raise PermissionError()


sys.addaudithook(restrict)
rows, notes = [], []
used = 0


def emit(where, value):
    global used
    value = str(value).strip()
    if not value:
        return
    used += len(value) + len(where)
    if used > 300000 or len(rows) >= 10000:
        raise OverflowError()
    rows.append([where, value])


def warn(note):
    if len(notes) < 20:
        notes.append(note)
    elif len(notes) == 20:
        notes.append('其余缺口略')


def office(data):
    with zipfile.ZipFile(data) as z:
        items = z.infolist()
        if len(items) > 2000 or sum(x.file_size for x in items) > 64000000:
            raise OverflowError()
        if any(i.flag_bits & 1 or i.filename.lower().endswith('vbaproject.bin') for i in items):
            raise ValueError()
        if any('/media/' in i.filename for i in items):
            warn('图片未识别')
    data.seek(0)


def word(data):
    from docx import Document
    from docx.table import Table
    doc = Document(data)
    warn('仅正文和表格，不含页眉、批注或文本框')
    for n, block in enumerate(doc.iter_inner_content(), 1):
        if isinstance(block, Table):
            for r, row in enumerate(block.rows, 1):
                emit(f'表块{n}行{r}', ' | '.join(cell.text for cell in row.cells))
        else:
            emit(f'段落{n}', block.text)


def excel(data):
    import openpyxl
    from openpyxl.utils import get_column_letter
    formulas = openpyxl.load_workbook(data, read_only=True, keep_links=False)
    values = openpyxl.load_workbook(io.BytesIO(data.getvalue()), read_only=True, data_only=True, keep_links=False)
    count = 0
    warn('公式只列原式和已有缓存，未重算。仅读可见工作表，含其中隐藏行列')
    for sheet in formulas.worksheets:
        if sheet.sheet_state != 'visible':
            warn('跳过隐藏工作表')
            continue
        cached = values[sheet.title]
        for book in (sheet, cached):
            book.reset_dimensions()
        for r, (line, cache) in enumerate(zip(sheet.rows, cached.rows, strict=True), 1):
            count += len(line)
            if count > 300000 or r > 100000:
                raise OverflowError()
            cells = []
            for c, (cell, val) in enumerate(zip(line, cache, strict=True), 1):
                if cell.value is None:
                    continue
                value = str(cell.value)
                if cell.data_type == 'f':
                    value += ' [缓存: ' + (str(val.value) if val.value is not None else '未知') + ']'
                cells.append(f'{get_column_letter(c)}{r}: {value}')
            emit(f'{sheet.title}!行{r}', ' | '.join(cells))


def legacy_excel(data):
    import xlrd
    from xlrd.formula import colname
    warn('旧版表格仅含可见工作表的存储值，不含公式原文')
    book = xlrd.open_workbook(file_contents=data.getvalue(), on_demand=True)
    for sheet in book.sheets():
        if sheet.visibility:
            warn('跳过隐藏工作表')
            continue
        if sheet.nrows * sheet.ncols > 300000:
            raise OverflowError()
        for r in range(sheet.nrows):
            emit(f'{sheet.name}!行{r+1}', ' | '.join(
                f'{colname(c)}{r+1}: {v}' for c, v in enumerate(sheet.row_values(r)) if v != ''))


def pdf(data):
    from pypdf import PdfReader
    reader = PdfReader(data)
    if reader.is_encrypted:
        raise ValueError()
    if len(reader.pages) > 300:
        raise OverflowError()
    warn('仅提取文字层，图片和表格布局未核实')
    for i, page in enumerate(reader.pages, 1):
        value = page.extract_text()
        if not value.strip():
            warn(f'第{i}页无文字层，可能需 OCR')
        emit(f'第{i}页', value)


def main():
    kind = sys.argv[1]
    data = io.BytesIO(sys.stdin.buffer.read(16777217))
    if data.getbuffer().nbytes > 16777216:
        raise OverflowError()
    if kind in ('docx', 'xlsx'):
        office(data)
    {'pdf': pdf, 'docx': word, 'xlsx': excel, 'xls': legacy_excel}[kind](data)
    sys.stdout.buffer.write(json.dumps({'rows': rows, 'notes': notes}, ensure_ascii=False).encode())


if __name__ == '__main__':
    try:
        main()
    except ImportError:
        sys.exit(3)
    except OverflowError:
        sys.exit(4)
    except Exception:
        sys.exit(5)
