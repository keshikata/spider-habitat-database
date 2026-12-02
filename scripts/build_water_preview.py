"""Build a local coast / river-like water preview without changing existing strata."""
import argparse
import collections
from concurrent.futures import ProcessPoolExecutor
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import shutil

from build_data import ROOT, mesh_xy, pixel_area_km2
from build_elevation_ready import pack, unpack
from build_spatial import STEP, task, write

WATER_BITS = 3072 | 196608
COAST_RULES = {"H132", "H134", "H135"}
RIVER_RULES = {"H069", "H084", "H124", "H125"}
CONTEXT_MODEL = "spatial-exploration-1.4.0-habitat-context-v1"
CONTEXT_METHOD = "habitat-context-v1"


def rebuild(job):
    rebuilt = task(job)
    return rebuilt["info"] if rebuilt else None


def pairs(flat):
    return zip(flat[::2], flat[1::2])


def group(flat):
    return collections.Counter(dict(pairs(flat)))


def flats(counter):
    return [value for k, n in sorted(counter.items()) if n > 0 for value in (k, n)]


def link(source, dest):
    try:
        os.link(source, dest)
    except OSError:
        shutil.copyfile(source, dest)


def adapt_rules(approved, native):
    new_rules = {r["id"]: r for rules in native.values() for r in rules}
    enabled = {}
    for rule_id in COAST_RULES | RIVER_RULES:
        r = new_rules[rule_id]
        if not r["supported"] or r["pending"] or (r["coast"], r["river"]) != (rule_id in COAST_RULES, rule_id in RIVER_RULES):
            raise ValueError(f"Unsupported source rule: {rule_id}")
        coast = r["coast"]
        limits = [s for s in r["limitations"] if not s.startswith(("標高条件は未実装", "河川中心線への近さ"))]
        limits.append("行政区域の海側の外縁で近似します。干潮時の水際は判定できません。" if coast else
                      "細長く続く土地被覆の水域を川と推定します。運河が含まれたり、細い流路や幅の広い河川が抜けたりします。")
        if rule_id in {"H084", "H125"}:
            limits.append("川の近くの草地を使います。堤防で囲まれた範囲や冠水域は判定できません。")
        elevation = set(r["elevation"]) != {0, 1, 2, 3}
        enabled[rule_id] = {**r, "baseClasses": r["classes"], "proxy": True, "publicationHold": [],
                            "elevationRequired": elevation, "limitations": limits,
                            "waterProxy": "n03-coast" if coast else "jaxawater-river"}
    return {s: [enabled.get(r["id"], r) for r in rules] for s, rules in approved.items()}


def adapt_context_rules(rules, has_buildings):
    from habitat_context import FLAGS
    plant = [3, 4, 5, 6, 7, 8, 9, 11, 13]
    forest = [6, 7, 8, 9, 11]
    land = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14]
    context = {}

    def add(ids, name, classes, note, *, elevation=None, water=False, river=False):
        value = {"context": name, "contextFlag": FLAGS[name], "classes": classes,
                 "baseClasses": classes, "supported": True, "proxy": True, "pending": [],
                 "publicationHold": [], "limitations": [note], "vegetation": 0, "edge": False,
                 "rice": False, "coast": False, "river": river, "water": water, "built": False,
                 "elevation": elevation if elevation is not None else [0, 1, 2, 3],
                 "elevationRequired": elevation is not None}
        if river:
            value["waterProxy"] = "jaxawater-river"
        for identifier in ids.split():
            context[identifier] = value

    add("H004", "subalpine", plant + [10], "植生図のコケモモ－トウヒクラス域で近似します。調査時期や植生図の区分に左右されます。")
    add("H178", "alpine", plant + [10], "植生図の高山帯自然植生域で近似します。調査時期や植生図の区分に左右されます。")
    add("H062", "island", land, "範囲を確認済みの離島だけを集計します。島の割り当ては約250mメッシュ単位です。", elevation=[0])
    satoyama = "周囲約250mで樹林・竹林と田畑がそれぞれ10%以上、人工構造物が20%未満の場所で近似します。土地の管理状況は判定できません。"
    partial = "記載された範囲のうち、里山の条件を満たす場所を集計します。" + satoyama
    add("H162", "satoyama", plant, satoyama)
    add("H091 H163 H164", "satoyama", plant, partial)
    add("H092 H165", "satoyama", forest, partial)
    add("H168", "satoyama", forest, satoyama)
    add("H170", "satoyama", forest + [5], satoyama)
    add("H094 H095", "satoyama", [5], partial)
    add("H172 H173", "satoyama", [5], satoyama)
    add("H093", "satoyama", plant, partial, water=True)
    add("H166", "satoyama", forest, partial + "水面が映りにくい細い渓流は抜ける場合があります。", river=True)
    add("H070", "marsh-near", [5], "内陸の湿原植生を起点に周囲100mの草地を集計します。植生図に載らない沼沢は抜ける場合があります。", elevation=[0, 1])
    add("H126", "marsh-near", plant, "内陸の湿原植生を起点に周囲100mの植生を集計します。植生図に載らない沼沢は抜ける場合があります。")
    add("H058", "urban-disturbed", [10], "人工構造物の多い場所で植生図に造成地として記録された裸地を集計します。未利用地全般を判定する条件ではありません。")
    if has_buildings:
        indoors = "建物のある場所の目安です。階・部屋・屋内の状態は判定できず、表示面積は建物内の床面積ではありません。"
        around = "建物が推定された場所と周囲100mを集計します。建物の用途・屋内の状態は判定できません。"
        add("H112", "building", [2], indoors)
        add("H099", "building", [2], indoors, elevation=[0])
        add("H110", "building-near", land, around)
        add("H048 H050 H156", "urban-building-near", land, "周囲約250mで建物のある画素が10%以上の場所に絞ります。" + around)
    return {sid: [{**rule, **context[rule["id"]]} if rule["id"] in context else rule for rule in values]
            for sid, values in rules.items()}


def build(args):
    source, output = args.source, args.out
    output.mkdir(parents=True, exist_ok=False)
    if args.context:
        from habitat_context import FLAGS, STRIDE as CONTEXT_STRIDE
    building_metadata = args.context / "buildings" / "sources.json" if args.context else None
    have_buildings = bool(building_metadata and building_metadata.is_file())
    if args.context and (args.context / "buildings").exists() and not have_buildings:
        raise ValueError("Building provenance is incomplete")
    manifest = json.loads((source/"manifest.json").read_bytes())
    summary = json.loads((source/"summary.json").read_bytes())
    geography = json.loads(gzip.decompress((source/"geography.json.gz").read_bytes()))
    native = json.loads((args.native/"summary.json").read_bytes())
    source_hash = hashlib.sha256((source/"manifest.json").read_bytes()).hexdigest()
    if (manifest["schema"] != 6 or summary["localOnly"] != bool(args.context) or not summary.get("elevationApproval")
            or geography["sourceManifestSHA256"] != source_hash
            or args.context and (summary.get("waterProxyTrialPrefectures") or summary.get("habitatContextMethod"))):
        raise ValueError("Expected the approved elevation release")
    if args.context:
        summary["rules"] = adapt_context_rules(summary["rules"], have_buildings)
    else:
        summary["rules"] = adapt_rules(summary["rules"], native["rules"])
    catalog = json.loads((ROOT/"site/data/catalog.json").read_bytes())
    tiles = manifest["tiles"]
    files = [args.rasters/r/n for r in catalog["regions"] for n in ("lulc_2024.tif", "dem_10m.tif", "admin_code.tif")]
    fingerprints = {(f.parent.name, f.name): (f.stat().st_size, f.stat().st_mtime_ns) for f in files}
    for item in native["sources"]:
        if fingerprints[(item["region"], item["file"])] != (item["bytes"], item["mtimeNs"]):
            raise ValueError("Source raster differs from the approved edition")
    if not (args.coast/"coast-index.fgb").is_file():
        raise ValueError("Run prepare_water_coast.py first")
    groups = {}
    for region in catalog["regions"]:
        rows = json.loads((ROOT/f"site/data/{region}.json").read_bytes())["cells"]
        index = collections.defaultdict(list)
        for code, prefecture, counts in rows:
            x, y = mesh_xy(code)
            index[(x//STEP, y//STEP)].append((x, y, prefecture, counts))
        groups[region] = index
    stamp_inputs = {
        "approvedManifestSHA256": source_hash,
        "coast": json.loads((args.coast/"coast-source.json").read_bytes()),
        "tools": {f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in
                  [Path(__file__), Path(__file__).with_name("water_proxies.py"), Path(__file__).with_name("build_spatial.py")]},
    }
    if args.context:
        stamp_inputs["habitatContext"] = json.loads((args.context / "sources.json").read_bytes())
        stamp_inputs["tools"]["habitat_context.py"] = hashlib.sha256(Path(__file__).with_name("habitat_context.py").read_bytes()).hexdigest()
        if have_buildings:
            stamp_inputs["buildings"] = json.loads(building_metadata.read_bytes())
    stamp = hashlib.sha256(json.dumps(stamp_inputs, sort_keys=True).encode()).hexdigest()
    jobs = []
    selected = set(args.prefs or ())
    processed_prefs = set()
    for i, tile in enumerate(tiles):
        region, tx, ty = tile["id"].rsplit("-", 2)
        if selected and not (selected & set(tile["prefs"])):
            continue
        processed_prefs.update(tile["prefs"])
        tx, ty = int(tx), int(ty)
        jobs.append((i, (region, tx, ty, groups[region][(tx, ty)], str(args.rasters), str(output),
                         stamp, None, True, {"root": str(args.references), "prefs": catalog["regions"][region],
                         "elevationStep": 100, "excludeHeldDistances": True, "waterProxy": str(args.coast),
                         "habitatContext": str(args.context) if args.context else None})))
    print(json.dumps({"tilesToCheck": len(jobs), "workers": args.workers}), flush=True)

    coarse = {tuple(r[:3]): group(r[3]) for r in unpack(source, manifest["overview"])["cells"]}
    regional = {(*r[:3], int(r[4])): group(r[3]) for r in geography["overview"]}
    prefectures = {p: collections.Counter({int(k): n for k, n in a["areas"].items()}) for p, a in summary["summary"].items()}
    island_areas = {rid: collections.Counter({int(k): n for k, n in a["areas"].items()}) for rid, a in geography["regions"].items()}
    updated = tiles[:]
    changed_rows = 0
    changed_tiles = 0
    for_area = {}
    mainland = set(map(int, geography["mainland"].values())) if args.context else set()
    changed_context = collections.Counter()
    context_values = collections.Counter()
    with ProcessPoolExecutor(max_workers=args.workers) as executor:
        for done, ((index, _), after_info) in enumerate(zip(jobs, executor.map(rebuild, [job for _, job in jobs])), start=1):
            if done % 25 == 0:
                print(json.dumps({"tilesChecked": done, "tilesChanged": changed_tiles, "changedRows": changed_rows}), flush=True)
            if after_info is None:
                continue
            before_info = tiles[index]
            before = unpack(source, before_info)["cells"]
            after = unpack(output, after_info)["cells"]
            if len(before) != len(after):
                raise ValueError(f"Grid rows changed: {before_info['id']}")
            runs = geography["tiles"][before_info["id"]]
            if args.context:
                current = 0
                island_changed = False
                for row_index, row in enumerate(after):
                    while current + 1 < len(runs) and runs[current + 1][0] <= row_index:
                        current += 1
                    region_id = runs[current][1]
                    if region_id and region_id not in mainland:
                        island_changed = True
                        row[3] = flats({k + CONTEXT_STRIDE * FLAGS["island"]: n for k, n in pairs(row[3])})
                if before == after:
                    continue
                if island_changed:
                    after_info = {**after_info, **pack(output, before_info["id"], {"schema": 6, "step": 1, "cells": after}, local_container=True)}
            updated[index] = after_info
            changed_tiles += 1
            current = 0
            for row_index, (a, b) in enumerate(zip(before, after)):
                if a[:3] != b[:3]:
                    raise ValueError("Grid identifiers changed")
                if a[3] == b[3]:
                    continue
                restored = collections.Counter()
                for k, count in pairs(b[3]):
                    restored[k % CONTEXT_STRIDE if args.context else k & ~WATER_BITS] += count
                    if args.context:
                        context_values[k // CONTEXT_STRIDE] += count
                if restored != group(a[3]):
                    raise ValueError(f"Existing conditions changed in {before_info['id']}")
                while current+1 < len(runs) and runs[current+1][0] <= row_index:
                    current += 1
                region_id = runs[current][1]
                x, y, p = a[:3]
                key = (x//64*64, y//64*64, p)
                area = for_area.get(y)
                if area is None:
                    area = for_area[y] = pixel_area_km2((y+.5)/480)
                delta = group(b[3])
                delta.subtract(group(a[3]))
                coarse[key].update(delta)
                delta_area = {k: n*area for k, n in delta.items() if n}
                prefectures[str(p)].update(delta_area)
                if region_id:
                    regional[(*key, region_id)].update(delta)
                    island_areas[str(region_id)].update(delta_area)
                changed_rows += 1
    if changed_rows == 0:
        raise ValueError("No habitat strata changed")

    for orig, final in zip(tiles, updated):
        if orig is final:
            link(source/orig["file"], output/orig["file"])

    def new_areas(counter, old):
        if any(value < -1e-7 for value in counter.values()):
            raise ValueError("Negative candidate area")
        cleaned = {str(k): max(value, 0) for k, value in sorted(counter.items()) if value > 1e-9}
        if not math.isclose(sum(cleaned.values()), sum(old.values()), abs_tol=1e-7):
            raise ValueError("Total area changed")
        return cleaned

    for p, rec in summary["summary"].items():
        rec["areas"] = new_areas(prefectures[p], rec["areas"])
    for rid, rec in geography["regions"].items():
        rec["areas"] = new_areas(island_areas[rid], rec["areas"])
    ordinary_rows = [[*key, flats(counts)] for key, counts in sorted(coarse.items())]
    geography["overview"] = [[*key[:3], flats(counts), key[3]] for key, counts in sorted(regional.items())]
    # The delivery builder will use prefecture shards and query indices for normal reads.
    manifest["overview"] = {**pack(output, "overview", {"schema": 6, "step": 64, "cells": ordinary_rows}, local_container=True), "cells": len(ordinary_rows)}
    manifest["tiles"] = updated
    summary.update(localOnly=True, publicationPolicy="local-elevation-water-proxy-v1",
                   waterProxyMethod="n03-2025-and-jaxa-2024-water-v1",
                   waterProxyTrialPrefectures=sorted(processed_prefs) if selected else [],
                   model="spatial-exploration-1.4.0-water-proxy-v1")
    if args.context:
        for name, flag in FLAGS.items():
            changed_context[name] = sum(n for code, n in context_values.items() if code & flag)
        summary.update(habitatContextMethod=CONTEXT_METHOD, model=CONTEXT_MODEL,
                       habitatContextTrialPrefectures=summary["waterProxyTrialPrefectures"],
                       waterProxyTrialPrefectures=[])
        summary["source"] += "。植生帯・里山・湿原の周囲などを、植生図・土地被覆・地域区分から近似。"
        if have_buildings:
            summary["buildingContext"] = stamp_inputs["buildings"]["source"]
            summary["source"] += "。建物の近似：欧州委員会JRC GHS-BUILT-S R2023A（2018年、CC BY 4.0）を加工。"
            summary["license"] += " / JRC GHS-BUILT-S CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ （取得 2026-12-02）"
    else:
        summary["source"] += "。海岸の近似：国土数値情報 行政区域2025を加工。河川の近似：JAXA HRLULC 2024JPN_v25.04の水域を加工。"
    manifest["model"] = summary["model"]
    write(output/"summary.json", summary)
    write(output/"manifest.json", manifest)
    new_digest = hashlib.sha256((output/"manifest.json").read_bytes()).hexdigest()
    geography["sourceManifestSHA256"] = new_digest
    gi = pack(output, "geography", geography, local_container=True)
    (output/gi["file"]).replace(output/"geography.json.gz")
    write(output/"geography-manifest.json", {"schema": 1, **{k:v for k,v in gi.items() if k!="file"},
                                           "sourceManifestSHA256":new_digest})
    write(output/"water-proxy-reconciliation.json", {**stamp_inputs, "checkedTiles": len(jobs), "changedTiles": changed_tiles,
                                                     "checkedChangedRows": changed_rows, "incrementalProjection": "exact",
                                                     "trialPrefectures": summary.get("habitatContextTrialPrefectures", summary["waterProxyTrialPrefectures"]),
                                                     "contextMatchingPixels": dict(changed_context)})
    print(json.dumps({"complete":True, "changedRows": changed_rows, "changedTiles": changed_tiles}), flush=True)


if __name__ == "__main__":
    p=argparse.ArgumentParser()
    for name in ("source", "native", "out", "rasters", "references", "coast"):
        p.add_argument("--"+name, type=Path, required=True)
    p.add_argument("--context", type=Path)
    p.add_argument("--workers", type=int, default=6)
    p.add_argument("--prefs", type=int, nargs="+")
    build(p.parse_args())
