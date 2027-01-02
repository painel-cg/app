"""Lê os feeds públicos de sites de milhas e guarda só título, link e data das promoções."""
import json, re, sys, unicodedata, urllib.request, urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

AGENTE = 'leitor-rss-pessoal/1.0'
GNEWS = 'https://news.google.com/rss/search?hl=pt-BR&gl=BR&ceid=BR:pt-419&q='
FONTES = [
    ('Passageiro de Primeira', 'https://passageirodeprimeira.com/feed/'),
    ('Melhores Destinos', 'https://www.melhoresdestinos.com.br/milhas/feed'),
    ('Melhores Cartões', 'https://www.melhorescartoes.com.br/feed'),
    ('Pontos pra Voar', 'https://pontospravoar.com/feed/'),
] + [('', GNEWS + urllib.parse.quote(q + ' when:14d')) for q in (
    'bônus transferência Livelo', 'bônus transferência "Latam Pass"', 'bônus transferência Smiles',
    'compra de pontos Livelo desconto', 'compra de milhas "Latam Pass" desconto', 'compra de milhas Smiles desconto')]


def sem_acento(t):
    return unicodedata.normalize('NFD', t).encode('ascii', 'ignore').decode().lower()


def classificar(titulo):
    t = sem_acento(titulo)
    progs = []
    if 'latam pass' in t or ('latam' in t and re.search(r'milha|ponto', t)):
        progs.append('latam')
    if 'livelo' in t:
        progs.append('livelo')
    if 'smiles' in t:
        progs.append('smiles')
    if not progs:
        return None
    pct = [int(n) for n in re.findall(r'(\d{2,3})\s*%', t)]
    if re.search(r'transfer|bonific', t):
        tipo = 'transf'
    elif re.search(r'compr\w* (de )?(pontos|milhas)|(pontos|milhas) com (ate )?\d+% (de )?desconto', t):
        tipo = 'compra'
    elif 'clube' in t:
        tipo = 'clube'
    elif re.search(r'a partir de .*(milhas|pontos)', t):
        tipo = 'resgate'
    else:
        return None
    bonus = max(pct) if pct and re.search(r'bonus|bonific', t) and max(pct) <= 300 else 0
    return {'progs': progs, 'tipo': tipo, 'bonus': bonus}


def ler(nome, url):
    req = urllib.request.Request(url, headers={'User-Agent': AGENTE})
    with urllib.request.urlopen(req, timeout=30) as r:
        raiz = ET.fromstring(r.read(3_000_000))
    for item in raiz.iter('item'):
        titulo = (item.findtext('title') or '').strip()
        link = (item.findtext('link') or '').strip()
        fonte = nome or (item.findtext('source') or 'Google Notícias').strip()
        if not nome:
            titulo = re.sub(r'\s+-\s+[^-]+$', '', titulo)
        try:
            data = parsedate_to_datetime(item.findtext('pubDate')).astimezone(timezone.utc)
        except (TypeError, ValueError):
            continue
        if titulo and link.startswith('https://'):
            yield {'t': titulo[:200], 'u': link, 'f': fonte[:40], 'd': data.isoformat(timespec='minutes')}


def main(saida, anterior):
    try:
        with open(anterior, encoding='utf-8') as a:
            velhos = json.load(a).get('itens', [])
    except (OSError, ValueError):
        velhos = []
    novos, erros, ok = [], [], []
    for nome, url in FONTES:
        rotulo = nome or urllib.parse.unquote(url.split('&q=')[-1])
        try:
            itens = list(ler(nome, url))
            novos += itens
            ok.append(f'{rotulo}: {len(itens)}')
        except Exception as e:  # uma fonte fora do ar não derruba as outras
            erros.append(f'{rotulo}: {e}')
    corte = (datetime.now(timezone.utc) - timedelta(days=15)).isoformat(timespec='minutes')
    vistos, itens = set(), []
    # os sites especializados vêm primeiro na lista, então ganham nos repetidos
    for i in novos + velhos:
        chave = re.sub(r'\W+', '', sem_acento(i['t']))[:60]
        c = classificar(i['t'])
        if not c or i['d'] < corte or chave in vistos or i['u'] in vistos:
            continue
        vistos.update((chave, i['u']))
        itens.append({**i, **c})
    itens.sort(key=lambda i: i['d'], reverse=True)
    with open(saida, 'w', encoding='utf-8') as s:
        json.dump({'gerado': datetime.now(timezone.utc).isoformat(timespec='minutes'), 'itens': itens[:60],
                   'fontes': ok, 'erros': erros}, s, ensure_ascii=False, indent=1)
    print('ok', ok, 'erros', erros, 'itens', len(itens))


main(sys.argv[1], sys.argv[2])
