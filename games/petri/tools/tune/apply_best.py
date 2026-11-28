#!/usr/bin/env python3
# Записывает найденные параметры (best.json) в balance.js: CHARACTERS, DIFFICULTY.medium, общие значения AI_BASE.
import json, re, sys
best = json.load(open(sys.argv[1]))
path = sys.argv[2]
s = open(path, encoding='utf-8').read()

def fmt(v):
    if isinstance(v, float):
        t = ('%.3f' % v).rstrip('0').rstrip('.')
        return t if t else '0'
    return str(v)

# 1) общие значения AI_BASE
for k, v in best.items():
    p = k.split('.')
    if p[0] != 'base':
        continue
    pat = re.compile(r'(\b%s: )[-0-9.]+' % re.escape(p[1]))
    m = pat.search(s[s.index('export const AI_BASE'):s.index('// Сложность ИИ')])
    assert m, k
    start = s.index('export const AI_BASE')
    end = s.index('// Сложность ИИ')
    blk = pat.sub(lambda mm: mm.group(1) + fmt(v), s[start:end], count=1)
    s = s[:start] + blk + s[end:]

# 2) сложность Средний
for k, v in best.items():
    p = k.split('.')
    if p[0] != 'diff':
        continue
    pat = re.compile(r"(\b%s:\s+\{[^\n]*?\b%s: )[-0-9.]+" % (p[1], re.escape(p[2])))
    assert pat.search(s), k
    s = pat.sub(lambda mm: mm.group(1) + fmt(v), s, count=1)

# 3) характеры
names = {'predator': 'Хищник', 'colonizer': 'Колонизатор', 'scavenger': 'Падальщик'}
groups = [
    ('осторожность', ['reserveMin', 'reserveMul', 'reserveCap', 'defPool', 'defMin', 'lockMul', 'lockBuf']),
    ('цели и сила удара', ['margin', 'neutralMargin', 'sendFrac', 'srcMin', 'takeMax', 'expand', 'enemyBias', 'fightBias', 'pressure', 'distScale', 'recapBonus']),
    ('темп', ['intervalMul', 'patience', 'warmup', 'enemyCd', 'enemyOps', 'expandOps', 'upFill', 'upMax']),
]
out = ['// Характеры штаммов (переопределяют AI_BASE). Значения подобраны поиском по сидам, см. отчёт о балансе.', 'export const CHARACTERS = {']
for c in ['predator', 'colonizer', 'scavenger']:
    out.append("  %s: {" % c)
    out.append("    name: '%s'," % names[c])
    for title, keys in groups:
        items = ['%s: %s' % (k, fmt(best['char.%s.%s' % (c, k)])) for k in keys if 'char.%s.%s' % (c, k) in best]
        out.append('    // %s' % title)
        out.append('    ' + ', '.join(items) + ',')
    out.append('  },')
out.append("  passive:    { name: 'Пассивный',   margin: 9.0,  reserveMul: 2.0, reserveMin: 10, sendFrac: 0.0,  upFill: 0.85, intervalMul: 2.0,  expand: 0.0, enemyBias: 0.0,  fightBias: 0.0, patience: 0.0, passive: true },")
out.append('};')
block = '\n'.join(out) + '\n'
a = s.index('// Характеры штаммов')
b = s.index('export const CHARACTER_ORDER')
s = s[:a] + block + s[b:]
open(path, 'w', encoding='utf-8').write(s)
print('ok')
