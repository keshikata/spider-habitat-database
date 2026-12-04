# データと図版の出典・利用条件

公開中の129環境版と、海岸・河川の近似を含む141環境の保存版で使う素材を示します。

| 素材 | 利用方法 |
| --- | --- |
| JAXA HRLULC 2024JPN_v25.04 | [土地利用土地被覆図](https://www.eorc.jaxa.jp/ALOS/jp/dataset/lulc_j.htm)を加工。141環境の保存版では細長い内陸水域から川沿いを近似します。[JAXAの利用条件](https://earth.jaxa.jp/ja/data/policy/)に従い、JAXA、データ名、加工を表示します。補助データの農林水産省の筆ポリゴン（2022年度公開、加工）と © OpenStreetMap contributors の道路網も表示します。 |
| 国土交通省・行政区域2025（N03） | [行政区域データ](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2025.html)を加工し、県・本土・離島の区分に使用します。海岸の近似に使うのは141環境の保存版です。配布元のCC BY 4.0表記と加工の明示を付けます。配布元には国土地理院長の複製承認（R 6JHf 503）の表示もあります。海側の外縁から求めた距離を地図・集計に使って公開する場合は、[国土地理院の二次利用の案内（Q1-24）](https://www.gsi.go.jp/LAW/2930-qa.html)に照らして申請の要否を確認します。 |
| 環境省・現存植生図2024 | [環境省生物多様性センターの植生図](https://www.biodic.go.jp/kiso/vg/vg_kiso.html)を加工。元の8地域ブロックでCC BY 4.0の利用条件を確認しました。凡例に基づく近似で、調査時点や調査縮尺に左右されます。 |
| 欧州委員会JRC・GHS-BUILT-S R2023A | 公開版の追加環境と保存版の建物条件に2018年の10m版を使用します。日本の範囲をサイトの格子に合わせ、建物面積の推定値から条件を作りました。使用と加工の表示を付けます。[データの引用](https://doi.org/10.2905/9F06F36F-4B11-47EC-ABB0-4F8B7B1D72EA) · [CC BY 4.0の配布条件](https://registry.opendata.aws/ghs-built-s/) |
| 国土地理院・基盤地図情報の数値標高モデル10m | 測量法第30条に基づく使用承認 R 8JHs 623。申請書に記載したデータから100m帯の集計を作ります。原データや10m画素ごとの連続標高値は配信しません。[承認範囲と条件](elevation-release-readiness.md) |
| Japan Spider Catalog | [Japan Spider Catalog ver. 2.0.7](https://japan-spider-catalog.pages.dev/)（2026年10月8日取得）の分類・分布記録を選別・集計。データの利用条件に従い、引用と加工の明示を付けます。 |
| World Spider Catalog | [Data Resources](https://wsc.nmbe.ch/dataresources)のCC BY-NC-SA 4.0に従います。World Spider Catalog (2026), Natural History Museum Bernを出典とし、加工した学名対応に適用します。 |
| 生息環境の情報 | 小野展嗣・緒方清人（2018）『日本産クモ類生態図鑑 自然史と多様性』東海大学出版部。環境の記述を整理して計算条件に対応させました。 |
| 背景地図・地図ライブラリ | [地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)は、公開版では「淡色地図」を選ぶと取得します。保存版は「淡色地図」が初期表示です。「背景なし」に切り替えると新たなタイル画像の取得を止めます。タイル画像は保存して再配布しません。Leaflet 1.9.4はBSD 2-Clauseです。 |

行政区域・植生・建物データの[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja)では、出典・加工の明示とライセンスへのリンクを付けます。別の素材の利用条件は引き続き適用されます。

## 海岸線・河川の保留

国土数値情報の[海岸線C23](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-C23.html)と[河川W05](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-W05.html)は、[旧国土情報利用約款](https://nlftp.mlit.go.jp/ksj/other/agreement_02.html)で空間演算結果とデータベースの配布を区別しています。加工した距離を本サイトの形式で配布できることは確認できていません。141環境の保存版で試算した近似には、上表の行政区域とJAXAの水域を使用します。

## 発表資料

2026年4月の発表資料20ページをWeb用に編集しています。発表者の氏名を外し、自己作成または利用条件を確認済みのアイコンを使用しています。

4ページの右側は、国立環境研究所（2020）「[限られた生物分布データから、よりよい保護区を選定](https://www.nies.go.jp/whatsnew/20200110/20200110.html)」の図1の引用です。発表した手法との違いを説明するために、引用箇所と出典を示しています。標高を使った6・9～12ページの図版は承認範囲に含まれ、Web用画像に指定表示を付けています。発表当時の結果と現在のサイトの計算は別のものです。
