"""Curva de juros, indicadores de risco e manchetes para o Radar. Só dados públicos; não lê dado de usuário."""
import json, re, sys, unicodedata, datetime, urllib.request, urllib.parse
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

AGENTE = 'Mozilla/5.0 (leitor pessoal de dados publicos)'
HOJE = datetime.datetime.now(datetime.timezone.utc).date()


def baixar(url, dados=None, t=60):
    corpo = urllib.parse.urlencode(dados).encode() if dados else None
    req = urllib.request.Request(url, data=corpo, headers={'User-Agent': AGENTE, 'Accept': '*/*'})
    with urllib.request.urlopen(req, timeout=t) as r:
        return r.read(5_000_000)


def numero(t):
    return float(t.replace('.', '').replace(',', '.'))


def interpolar(pontos, du):
    if du <= pontos[0][0]:
        return pontos[0][1]
    for (a, x), (b, y) in zip(pontos, pontos[1:]):
        if a <= du <= b:
            return x + (y - x) * (du - a) / (b - a)
    return pontos[-1][1]


def montar(pontos, ref, fonte):
    r = {'data': ref.strftime('%d/%m/%Y'), 'fonte': fonte}
    for ano in (2027, 2028, 2030):
        du = max(21, (datetime.date(ano, 12, 31) - ref).days * 252 / 365)
        r[str(ano)] = round(interpolar(pontos, du), 2)
    return r


def anbima():
    # a Anbima publica a curva dos títulos prefixados dos últimos dias úteis
    erro = 'sem arquivo'
    for volta in range(0, 8):
        dia = HOJE - datetime.timedelta(days=volta)
        if dia.weekday() > 4:
            continue
        try:
            txt = baixar('https://www.anbima.com.br/informacoes/est-termo/CZ-down.asp',
                         {'Idioma': 'PT', 'Dt_Ref': dia.strftime('%d/%m/%Y'), 'saida': 'csv'}).decode('latin-1')
        except Exception as e:
            erro = f'{type(e).__name__} {e}'
            continue
        pontos, col = [], None
        for linha in txt.splitlines():
            c = [x.strip() for x in linha.split(';')]
            if c[0].lower().startswith(('vertices', 'vértices')):
                col = next((i for i, x in enumerate(c) if 'PREF' in x.upper()), None)
            elif col is not None:
                if re.fullmatch(r'\d{1,2}\.?\d{3}|\d{2,3}', c[0]) and len(c) > col:
                    if c[col]:
                        pontos.append((int(c[0].replace('.', '')), numero(c[col])))
                elif pontos:
                    break
        if len(pontos) >= 4 and all(3 < v < 40 for _, v in pontos):
            return montar(sorted(pontos), dia, 'Anbima')
        erro = f'formato inesperado: {txt[:120]!r}'
    raise RuntimeError(erro)


def sgs(serie, n=1):
    return json.loads(baixar(f'https://api.bcb.gov.br/dados/serie/bcdata.sgs.{serie}/dados/ultimos/{n}?formato=json'))


def divida():
    d = sgs(13762)[-1]
    return {'v': float(d['valor']), 'ref': d['data'][3:]}


def divida_focus():
    base = 'https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais'
    q = {'$top': '1', '$orderby': 'Data desc', '$format': 'json', '$select': 'Mediana,Data',
         '$filter': "Indicador eq 'Dívida bruta do governo geral' and DataReferencia eq '2027' and baseCalculo eq 0"}
    d = json.loads(baixar(base + '?' + urllib.parse.urlencode(q, quote_via=urllib.parse.quote, safe="$'")))['value'][0]
    return {'v': float(d['Mediana']), 'data': d['Data']}


def cambio():
    ini = (HOJE - datetime.timedelta(days=400)).strftime('%d/%m/%Y')
    l = json.loads(baixar('https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados?formato=json&dataInicial=' + ini))
    dia = lambda s: datetime.datetime.strptime(s, '%d/%m/%Y').date()
    serie = [(dia(x['data']), float(x['valor'])) for x in l]
    ult, v = serie[-1]
    antes = lambda n: [p for d, p in serie if d <= ult - datetime.timedelta(days=n)][-1]
    return {'v': v, 'data': ult.strftime('%d/%m/%Y'), 'd30': round((v / antes(30) - 1) * 100, 2),
            'd365': round((v / antes(365) - 1) * 100, 2)}


def ipca12():
    d = sgs(13522)[-1]
    return {'v': float(d['valor']), 'ref': d['data'][3:]}


TEMAS = {
    'fiscal': 'dívida pública contas do governo arcabouço fiscal when:10d',
    'precos': 'Tesouro Direto taxas IPCA+ prefixado when:7d',
    'juros': 'Copom Selic juros when:14d',
    'inflacao': 'IPCA inflação Brasil when:14d',
    'exterior': 'dólar câmbio Fed juros EUA when:7d',
    'imposto': 'imposto de renda renda fixa investimentos mudança when:30d',
}
FONTES = ('infomoney', 'valor', 'estadao', 'e-investidor', 'exame', 'g1', 'cnn brasil', 'agencia brasil', 'folha',
          'money times', 'seu dinheiro', 'uol', 'investnews', 'broadcast', 'o globo', 'bloomberg linea')


def sem_acento(t):
    return unicodedata.normalize('NFD', t).encode('ascii', 'ignore').decode().lower()


def noticias(consulta):
    raiz = ET.fromstring(baixar('https://news.google.com/rss/search?hl=pt-BR&gl=BR&ceid=BR:pt-419&q=' + urllib.parse.quote(consulta)))
    achadas, vistos = [], set()
    for i in raiz.iter('item'):
        fonte = (i.findtext('source') or '').strip()
        titulo = re.sub(r'\s+-\s+[^-]+$', '', (i.findtext('title') or '').strip())
        link = (i.findtext('link') or '').strip()
        chave = re.sub(r'\W+', '', sem_acento(titulo))[:50]
        if not titulo or not link.startswith('https://') or chave in vistos or not any(f in sem_acento(fonte) for f in FONTES):
            continue
        try:
            data = parsedate_to_datetime(i.findtext('pubDate')).astimezone(datetime.timezone.utc)
        except (TypeError, ValueError):
            continue
        vistos.add(chave)
        achadas.append({'t': titulo[:180], 'u': link, 'f': fonte[:40], 'd': data.isoformat(timespec='minutes')})
    return sorted(achadas, key=lambda x: x['d'], reverse=True)[:3]


def main(destino, anterior, mercado):
    try:
        with open(anterior, encoding='utf-8') as a:
            saida = json.load(a)
    except (OSError, ValueError):
        saida = {}
    erros = []

    def tentar(nome, fn):
        try:
            saida[nome] = fn()          # se uma fonte falhar, fica o valor anterior
        except Exception as e:
            erros.append(f'{nome}: {type(e).__name__} {e}'[:300])

    try:
        saida['juros'] = anbima()
    except Exception as e:
        erros.append(f'anbima: {e}'[:300])
        try:  # plano B: curva dos prefixados do próprio Tesouro Direto
            with open(mercado, encoding='utf-8') as m:
                t = json.load(m)['tesouro']
            ref = datetime.datetime.strptime(t['data'], '%d/%m/%Y').date()
            saida['juros'] = montar(sorted((d, v) for d, v in t['curva']), ref, 'Tesouro Direto')
        except Exception as e2:
            erros.append(f'curva do Tesouro: {e2}'[:300])
    for nome, fn in (('divida', divida), ('divida_focus', divida_focus), ('cambio', cambio), ('ipca12', ipca12)):
        tentar(nome, fn)
    velhas = saida.get('noticias', {})
    novas = {}
    for tema, consulta in TEMAS.items():
        try:
            novas[tema] = noticias(consulta) or velhas.get(tema, [])
        except Exception as e:
            erros.append(f'noticias {tema}: {e}'[:200])
            novas[tema] = velhas.get(tema, [])
    saida['noticias'] = novas
    saida['gerado'] = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    saida['erros'] = erros
    with open(destino, 'w', encoding='utf-8') as s:
        json.dump(saida, s, ensure_ascii=False, indent=1)
    print(json.dumps(saida, ensure_ascii=False, indent=1))


main(*sys.argv[1:4])
