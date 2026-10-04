"""Assemble prototype/kompas.html from parts/. Run from the prototype folder: python build.py"""
import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
P = lambda n: open(f'parts/{n}', encoding='utf-8').read()
sheets = P('5-sheets.html')
marker = '      </div>\n    </div><!-- /phone -->'
assert marker in sheets, 'sheet-layer close marker not found'
sheets = sheets.replace(marker, P('5b-extra-sheets.html') + P('5c-shopping-sharing-sheets.html') + marker)
out = ''.join([
    P('1-head.html'), P('2-shell.html'), P('3-scan-plan.html'), P('4-insights-settings.html'),
    P('4b-extra-screens.html'), P('4c-extra-screens.html'), P('4d-shopping-sharing-screens.html'), sheets, P('6-ds.html'),
    P('7-js.html'), P('7b-extra-js.html'), P('8-ar.html'), P('9-i18n.html'),
    P('10-extra-i18n.html') if os.path.exists('parts/10-extra-i18n.html') else '',
])
open('kompas.html', 'w', encoding='utf-8').write(out)
os.makedirs('figma-plugin', exist_ok=True)
open('figma-plugin/ui.html', 'w', encoding='utf-8').write(out + P('11-figma-export.html'))
print('built', len(out), 'bytes; plugin ui written')
