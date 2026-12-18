# python3 cmp.py <폴더 A> <폴더 B> : manifest.txt 의 덩어리를 값마다 견줌 (8비트: 다른 개수·최대 차이, 소수: 다른 개수·최대 차이)
import sys, numpy as np
A, B = sys.argv[1], sys.argv[2]; same = 0; rows = []
ma = dict((l.split()[0], l.split()[1:]) for l in open(A + '/manifest.txt')); mb = dict((l.split()[0], l.split()[1:]) for l in open(B + '/manifest.txt'))
for k, v in ma.items():
    w = mb.get(k)
    if w is None: rows.append((k, 'B 에 없음')); continue
    if v[0] == 'v':
        if float(v[1]) == float(w[1]): same += 1
        else: rows.append((k, f'값 {v[1]} vs {w[1]}'))
        continue
    if v == w: same += 1; continue
    dt = np.float32 if v[0] == 'f' else np.uint8; a = np.fromfile(f'{A}/zz_n_{k}.bin', dt); b = np.fromfile(f'{B}/zz_n_{k}.bin', dt)
    if a.size != b.size: rows.append((k, f'크기 {a.size} vs {b.size}')); continue
    d = np.abs(a.astype(np.float64) - b.astype(np.float64)); n = int((d > 0).sum()); rows.append((k, f'{n}개 / {a.size} ({100.0 * n / a.size:.4f} %), 최대 차이 {d.max():.6g}'))
print(f'완전히 같음 {same} / {len(ma)}'); [print(' 다름', k, '|', t) for k, t in rows]
