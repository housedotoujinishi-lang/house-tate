"""DONET「目標状況管理」読み取りCSV（docs/DONET_GOAL_MONTH_SCRAPE_INSTRUCTIONS.md の形式）を
売上目標_自動集計（区分=DONET）の行に変換する。

使い方: python3 scripts/donet_goal_to_snap.py 読み取り.csv [更新日時 'yyyy/mm/dd HH:MM'] > out.json
出力: {"rows": [[区分,種類,年月,担当者,金額(万円),件数,更新日時], ...], "check": [...]}

ルール
- 項目に「売上」を含む行だけ使う（件数系は使わない）
- 担当者はフルネームの姓だけ（「杤岡　歩」→「杤岡」）。店舗合計 → 店舗全体
- 目標・実績とも空欄の月は入れない（DONETで「0」1つだけの月＝未設定）
- 店舗合計の実績は入れない（DONETは担当者の実績を店舗に合算していないため。店舗の実績は担当者の合計で出す）
- 単位が円・千円なら万円に直す。空欄はエラー（推測しない）
- 「2026年合計」の行は入れず、月の合計と一致するかの確認だけに使う
"""
import csv, io, json, re, sys
from datetime import datetime

def num(v):
    v = (v or '').strip().replace(',', '')
    return None if v == '' else float(v)

def main():
    src = open(sys.argv[1], encoding='utf-8-sig').read()
    at = sys.argv[2] if len(sys.argv) > 2 else datetime.now().strftime('%Y/%m/%d %H:%M')
    rows, sums, totals = [], {}, {}
    for r in csv.DictReader(io.StringIO(src)):
        if '売上' not in (r.get('項目') or ''):
            continue
        if (r.get('区分') or '合計').strip() not in ('合計', ''):
            raise SystemExit('区分が「合計」以外の行があります（売り/買い別に読めた？要確認）: %r' % r)
        unit = (r.get('単位') or '').strip()
        if unit == '':
            raise SystemExit('単位が空欄の行があります（扱いが決まるまで取り込まない）: %r' % r)
        k = {'万円': 1, '千円': 0.1, '円': 0.0001}.get(unit)
        if k is None:
            raise SystemExit('単位が不明: %r' % unit)
        name = (r.get('担当者') or '').strip()
        staff = '店舗全体' if name in ('店舗合計', '店舗全体', '店舗') else re.split(r'[ 　]+', name)[0]
        t, a = num(r.get('目標')), num(r.get('実績'))
        t = None if t is None else round(t * k, 1)
        a = None if a is None else round(a * k, 1)
        ym = (r.get('年月') or '').strip()
        if not re.fullmatch(r'\d{4}-\d{2}', ym):
            totals[staff] = (t, a)
            continue
        if t is None and a is None:
            continue
        if t is not None:
            rows.append(['DONET', '取込目標', ym, staff, t, '', at])
        if a is not None and staff != '店舗全体':
            rows.append(['DONET', '取込実績', ym, staff, a, '', at])
        s = sums.setdefault(staff, [0, 0])
        s[0] += t or 0
        s[1] += a or 0
    check = []
    for st, (t, a) in totals.items():
        s = sums.get(st, [0, 0])
        ok = (t is None or abs(s[0] - t) < 0.05) and (st == '店舗全体' or a is None or abs(s[1] - a) < 0.05)
        check.append({'staff': st, 'target_sum': round(s[0], 1), 'target_total': t, 'act_sum': round(s[1], 1), 'act_total': a, 'ok': ok})
    json.dump({'rows': rows, 'check': check}, sys.stdout, ensure_ascii=False, indent=1)

if __name__ == '__main__':
    main()
