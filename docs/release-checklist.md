# 公開用フォルダーの作成と確認

[本番サイト](https://spider-habitat-atlas.pages.dev/)はCloudflare Pagesで配信しています。初回公開は2026年10月8日、標高機能の公開は2026年12月2日、追加21環境の公開は2026年12月4日です。[標高機能の承認範囲](elevation-release-readiness.md)

## 公開版の再作成（129環境）

公開中の標高版108環境と、標高・海岸線距離・河川距離を除いた追加21環境を切り替えられます。背景地図の初期値は「背景なし」です。作業端末の `local/release-versions/README.md` で配信用フォルダーと識別値を確認します。

ソースと手順を公開しています。計算済みの全国データ、承認済みの配信ファイル、発表資料の図版は作業端末で管理します。全国試算版から21環境を取り出し、標高版の配信フォルダーと組み合わせます。リポジトリのルートで各パスを指定します。

~~~sh
node --max-old-space-size=10000 scripts/prepare-additional-habitats.mjs NATIONAL_TRIAL ADDITIONAL_DATA
node scripts/pack-spatial-delivery.mjs ADDITIONAL_DATA
node scripts/check-query-delivery.mjs ADDITIONAL_DATA
node scripts/build-additional-habitat-candidate.mjs APPROVED_UI_SITE ADDITIONAL_DATA NEW_SITE YYYY-MM-DD
node scripts/check-public-site.mjs NEW_SITE
~~~

1. 最後の引数は21環境の公開日（2026-12-04）です。画面だけを更新するときはこの日付を保ち、変更内容と日付を `site/index.html` の更新履歴に別途記載します。配信ファイルの識別値を版一覧と照合します。
2. 両方の環境の検索、地図、比較、CSV・GeoJSONと発表資料を確認します。標高版の地図と保存結果には承認番号 R 8JHs 623 があり、追加環境の保存結果に標高の集計値が入らないことを確認します。
3. 本番反映後は、配信IDと公開日時を版一覧に記録します。公開済み標高版の成果品URLの報告は、[承認条件](elevation-release-readiness.md)に従います。

### 画面だけを更新する場合

既存の108環境の配信フォルダーと検査済みの21環境のデータがあれば、上記の組み立てと検査の2コマンドだけを実行します。CSS、HTML、JavaScript は site から取り込みます。比較用の切り替えバーやテスト資料は配信しません。背景地図の初期値は「背景なし」です。

- 公開前に npm test を実行し、直前の配信版とファイルごとのハッシュを照合します。画面だけを変更した場合の差分は index.html、style.css、app.js、map.js に限定します。
- 旧版の配信ファイルとコミットを記録し、公開後は node scripts/check-deployment.mjs https://spider-habitat-atlas.pages.dev/ NEW_SITE で配信内容を照合します。

## 保存版（追加環境）を将来公開する場合

141環境の保存版は、行政区域から求めた海岸距離などに関する手続の要否を確認したうえで、次の手順で公開を検討します。

1. 全国の試算データと追加条件の照合記録をそろえます。作成方法と出典は[環境条件の見直し](habitat-context-review.md)を参照してください。
2. 適用する承認書と、成果品の履歴を記したJMP 2.0 XMLを確認します。公式提出資料や承認書の原本はGitの管理外に保管します。
3. `node scripts/stage-habitat-context.mjs APPROVAL_JSON TRIAL_DATA NEW_DATA JMP_XML` で、検証済みの全国データとメタデータを公開用データにまとめます。
4. `node scripts/build-public-site.mjs OUTPUT NEW_DATA SLIDES` で、新規の公開用フォルダーを作成します。
5. `node scripts/check-public-site.mjs OUTPUT`、`npm test`、`npm run check` を実行します。検索、表示範囲の変更、比較、CSV・GeoJSON、発表資料、出典と承認番号を画面で確認します。

成果品の配信フォルダーには、検査したアプリ、マニフェストで参照する配信データ、確認済みの資料図版と公開用メタデータを含めます。元DEM、研究用資料、申請書・承認書は保管用です。

## 本番への反映後

[Cloudflare Pagesの無料枠](https://developers.cloudflare.com/pages/platform/limits/)は20,000ファイル、1ファイル25MiBです。配信済みの版に問題が出た場合は、確認済みの直前の版へ戻します。公開後に画面と配信ファイルを再確認します。承認対象の成果品を公開した際は、[国土地理院に公開URLを報告](https://www.gsi.go.jp/LAW/2930-seika.html)します。GitHubでの説明文の更新とサイトの配信は独立しています。
