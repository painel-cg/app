"""Confere o analise.json antes de publicar. Uso: python3 -I analise_valida.py analise.json"""
import json, re, sys, datetime

CAMINHOS = ('fica', 'escada', 'trava', 'aos', 'fora')
CENARIOS = ('queda', 'parado', 'estresse')
RISCOS = ('fiscal', 'precos', 'juros', 'inflacao', 'exterior', 'imposto')
PROIBIDO = re.compile(r'\b(compre|invista|aplique|venda já|recomend\w*|sugiro|sugerimos|melhor opção|deve comprar|deve vender)\b', re.I)
erros = []


def texto(v, onde, maximo):
    if not isinstance(v, str) or not v.strip():
        return erros.append(f'{onde}: falta o texto')
    if len(v) > maximo:
        erros.append(f'{onde}: {len(v)} caracteres, máximo {maximo}')
    if '<' in v or '>' in v or 'http' in v:
        erros.append(f'{onde}: sem HTML e sem links')
    if PROIBIDO.search(v):
        erros.append(f'{onde}: linguagem de indicação ({PROIBIDO.search(v).group(0)})')
    sobra = re.sub(r'\{(selic|ipca|pre|ip)\}', '', v)
    if '{' in sobra or '}' in sobra:
        erros.append(f'{onde}: marcador desconhecido')


a = json.load(open(sys.argv[1], encoding='utf-8'))
try:
    dia = datetime.date.fromisoformat(a.get('data', ''))
    if abs((datetime.date.today() - dia).days) > 2:
        erros.append('data: tem de ser a de hoje')
except ValueError:
    erros.append('data: use AAAA-MM-DD')
texto(a.get('resumo'), 'resumo', 220)
pontos = a.get('pontos') or []
if not 2 <= len(pontos) <= 4:
    erros.append('pontos: de 2 a 4')
for i, p in enumerate(pontos):
    texto(p, f'pontos[{i}]', 240)
for k in CENARIOS:
    texto((a.get('cenarios') or {}).get(k), f'cenarios.{k}', 300)
for k in CAMINHOS:
    c = (a.get('caminhos') or {}).get(k) or {}
    for campo, maximo in (('resumo', 110), ('porque', 360), ('risco', 360), ('extra', 280)):
        texto(c.get(campo), f'caminhos.{k}.{campo}', maximo)
for k in RISCOS:
    texto((a.get('riscos') or {}).get(k), f'riscos.{k}', 450)
fontes = a.get('fontes') or []
if not 2 <= len(fontes) <= 6:
    erros.append('fontes: de 2 a 6')
for i, f in enumerate(fontes):
    if not str(f.get('u', '')).startswith('https://') or not str(f.get('t', '')).strip():
        erros.append(f'fontes[{i}]: precisa de t (título) e u (https)')
if erros:
    print('REPROVADO:\n' + '\n'.join(erros))
    sys.exit(1)
print('OK')
