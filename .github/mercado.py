# Busca dados públicos de mercado (Banco Central e Tesouro) e grava um JSON. Não lê nenhum dado de usuário.
import sys, json, csv, io, datetime, urllib.request, urllib.parse

def baixar(url, t=120):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Accept': '*/*'})
    with urllib.request.urlopen(req, timeout=t) as r:
        return r.read()

def sgs(serie):
    d = json.loads(baixar(f'https://api.bcb.gov.br/dados/serie/bcdata.sgs.{serie}/dados/ultimos/1?formato=json', 30))[0]
    return {'v': float(d['valor']), 'data': d['data']}

def focus(indicador, ano):
    base = 'https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais'
    q = {'$top': '1', '$orderby': 'Data desc', '$format': 'json', '$select': 'Mediana,Data',
         '$filter': f"Indicador eq '{indicador}' and DataReferencia eq '{ano}' and baseCalculo eq 0"}
    d = json.loads(baixar(base + '?' + urllib.parse.urlencode(q, quote_via=urllib.parse.quote, safe="$'"), 60))['value'][0]
    return float(d['Mediana']), d['Data']

def boletim():
    ipca, data = focus('IPCA', 2027)
    return {'data': data, 'ipca': ipca, **{str(a): focus('Selic', a)[0] for a in (2027, 2028, 2029)}}

TITULOS = {'pre2029': ('Tesouro Prefixado', '2029'), 'ipca2032': ('Tesouro IPCA+', '2032'),
           'sem2037': ('Tesouro IPCA+ com Juros Semestrais', '2037'), 'ipca2040': ('Tesouro IPCA+', '2040')}

def tesouro():
    url = ('https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/'
           'resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv')
    linhas = csv.DictReader(io.StringIO(baixar(url, 300).decode('latin-1')), delimiter=';')
    dia = lambda s: datetime.datetime.strptime(s, '%d/%m/%Y').date()
    ultimo, achados = None, []
    for l in linhas:
        d = dia(l['Data Base'])
        if ultimo is None or d > ultimo:
            ultimo, achados = d, []
        if d == ultimo:
            achados.append(l)
    saida = {'data': ultimo.strftime('%d/%m/%Y')}
    # curva dos prefixados (dias úteis até o vencimento, taxa): reserva para a curva da Anbima
    saida['curva'] = sorted([(dia(l['Data Vencimento']) - ultimo).days * 252 // 365, float(l['Taxa Compra Manha'].replace(',', '.'))]
                            for l in achados if l['Tipo Titulo'] == 'Tesouro Prefixado' and dia(l['Data Vencimento']) > ultimo)
    for chave, (tipo, ano) in TITULOS.items():
        for l in achados:
            if l['Tipo Titulo'] == tipo and l['Data Vencimento'].endswith(ano):
                saida[chave] = float(l['Taxa Compra Manha'].replace(',', '.'))
    return saida

destino, anterior = sys.argv[1], sys.argv[2]
try:
    saida = json.load(open(anterior))
except Exception:
    saida = {}
erros = []
for nome, fn in [('selic', lambda: sgs(432)), ('usd', lambda: sgs(1)), ('eur', lambda: sgs(21619)),
                 ('focus', boletim), ('tesouro', tesouro)]:
    try:
        saida[nome] = fn()          # se uma fonte falhar, fica o valor do dia anterior
    except Exception as e:
        erros.append(f'{nome}: {type(e).__name__} {e}'[:200])
saida['gerado'] = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
saida['erros'] = erros
json.dump(saida, open(destino, 'w'), ensure_ascii=False, indent=1)
print(json.dumps(saida, ensure_ascii=False, indent=1))
if len(erros) == 5:
    sys.exit(1)
