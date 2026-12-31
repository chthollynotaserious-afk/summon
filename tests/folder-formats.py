"""Synthetic fixtures only. No user files or provider calls."""
import sys
from pathlib import Path
build = Path(__file__).resolve().parents[2] / 'ux-build' / 'folder-read-01'
sys.path[:0] = [str(build/'reader'), str(build/'samples')]
from reportlab.pdfgen.canvas import Canvas
import docx
import openpyxl
import xlwt

dest = Path(sys.argv[1])
dest.mkdir()
pdf = Canvas(str(dest/'A.pdf'))
pdf.drawString(72,650,'PAGE-ONE')
pdf.showPage()
pdf.drawString(72,650,'PAGE-TWO')
pdf.showPage()
if '--four' not in sys.argv:
    pdf.showPage()
pdf.save()
doc = docx.Document()
doc.add_paragraph('风筝设计说明')
doc.add_table(rows=1,cols=2).cell(0,1).text='样品七'
doc.save(dest/'B.docx')
wb = openpyxl.Workbook()
wb.active.title='采购'
wb.active['C5']=41
wb.active['D5']='=C5+1'
wb.create_sheet('复核')['A2']='四十二'
wb.create_sheet('隐藏').sheet_state='hidden'
wb['隐藏']['A1']='HIDDEN'
wb.save(dest/'C.xlsx')
if '--four' in sys.argv:
    (dest/'D.txt').write_text('TEXT-FOUR',encoding='utf-8')
    sys.exit(0)
old=xlwt.Workbook()
old.add_sheet('清单').write(3,2,'旧表内容')
old.save(str(dest/'D.xls'))
