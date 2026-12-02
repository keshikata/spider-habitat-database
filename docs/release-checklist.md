# 公開用フォルダーの作成と確認

[本番サイト](https://spider-habitat-atlas.pages.dev/)はCloudflare Pagesで配信しています。初回公開は2026年10月8日、標高機能の公開は2026年12月2日です。[標高機能の承認範囲](elevation-release-readiness.md)

## 追加条件を含む版

1. 全国の試算データと追加条件の照合記録をそろえます。作成方法と出典は[環境条件の見直し](habitat-context-review.md)を参照してください。
2. 適用する承認書と、成果品の履歴を記したJMP 2.0 XMLを確認します。公式提出資料や承認書の原本はGitの管理外に保管します。
3. `node scripts/stage-habitat-context.mjs APPROVAL_JSON TRIAL_DATA NEW_DATA JMP_XML` で、検証済みの全国データとメタデータを公開用データにまとめます。
4. `node scripts/build-public-site.mjs OUTPUT NEW_DATA SLIDES` で、新規の公開用フォルダーを作成します。
5. `node scripts/check-public-site.mjs OUTPUT`、`npm test`、`npm run check` を実行します。検索、表示範囲の変更、比較、CSV・GeoJSON、発表資料、出典と承認番号を画面で確認します。

成果品の配信フォルダーには、検査したアプリ、マニフェストで参照する配信データ、確認済みの資料図版と公開用メタデータを含めます。元DEM、研究用資料、申請書・承認書は保管用です。

## 本番への反映後

[Cloudflare Pagesの無料枠](https://developers.cloudflare.com/pages/platform/limits/)は20,000ファイル、1ファイル25MiBです。配信済みの版に問題が出た場合は、確認済みの直前の版へ戻します。公開後に画面と配信ファイルを再確認し、[国土地理院に公開URLを報告](https://www.gsi.go.jp/LAW/2930-seika.html)します。GitHubでの説明文の更新とサイトの配信は独立しています。
