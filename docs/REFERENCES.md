# 参照元とオリジナルの範囲

## 公式API

- [TwitCasting API v2 / Supporter List](https://apiv2-doc.twitcasting.tv/#supporter-list): `GET https://apiv2.twitcasting.tv/users/{user_id}/supporters`、`offset`、`limit`（最大20）、`sort=new`、公開用ユーザーのフィールドを参照。
- [TwitCasting API v2](https://apiv2-doc.twitcasting.tv/): `X-Api-Version: 2.0`、Bearer認証、30リクエスト/60秒の制限を参照。同期は2.1秒以上のリクエスト開始間隔を設ける。
- [TwitCasting API / Implicit認証](https://apiv2-doc.twitcasting.tv/#implicit): `https://apiv2.twitcasting.tv/oauth2/authorize`、`response_type=token`、`state`検証、URLフラグメントのトークン応答を参照。Secretを必要としない運営者用補助に限定。
- [対象チャンネル](https://twitcasting.tv/lillil_0): チャンネル識別子と表示名の参照。実APIの認証通信・全件取得は未実施。

## 演出のアイデア

- [BetterTyped / react-cards-opening](https://github.com/BetterTyped/react-cards-opening): 開封前の「ため」からカードを見せる段階構成、カードのフリップ、光・きらめきによるレア演出の着想。
- [Game: Gacha Pull Reveal / DesignLounge](https://www.designlounge.live/p/game-gacha-pull-reveal): ガチャ開封体験の概念的な参照。ライブラリー、実装、画像の転載はしていない。

どちらからもコード、アートワーク、キャラクターはコピーしていない。キャスポンは依存ライブラリーなしのCSSアニメーションとWebAudioで独自実装。カプセルマシン、24点のSVGアバター、配色とレイアウトはこのプロジェクト用のオリジナル。サポーター本人にレア度を割り当てず、カードの見た目だけを独立抽選する。
