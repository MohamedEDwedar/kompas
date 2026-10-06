"""Assemble prototype/kompas.html from parts/. Run from the repo root: python prototype/build.py"""
import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
P = lambda n: open(f'parts/{n}', encoding='utf-8').read()
SCREEN_AREAS = ['today', 'money', 'plan', 'agenda', 'shopping', 'assist', 'settings']
SHEET_AREAS = ['shell'] + SCREEN_AREAS
screens = ''.join(P(f'areas/{a}-screens.html') for a in SCREEN_AREAS)
sheets = P('5-sheets.html')
marker = '      </div>\n    </div><!-- /phone -->'
assert marker in sheets, 'sheet-layer close marker not found'
sheets = sheets.replace(marker, ''.join(P(f'areas/{a}-sheets.html') for a in SHEET_AREAS) + marker)
out = ''.join([
    P('1-head.html'), P('2-shell.html'), screens, sheets, P('6-ds.html'),
    P('7-js.html'), P('7b-extra-js.html'), P('8-ar.html'), P('9-i18n.html'),
    P('10-extra-i18n.html') if os.path.exists('parts/10-extra-i18n.html') else '',
])
open('kompas.html', 'w', encoding='utf-8').write(out)
os.makedirs('figma-plugin', exist_ok=True)
open('figma-plugin/ui.html', 'w', encoding='utf-8').write(out + P('11-figma-export.html'))
print('built', len(out), 'bytes; plugin ui written')
