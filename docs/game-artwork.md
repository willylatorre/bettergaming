# Game catalog artwork

The `public/assets/game-art` files are served from BetterGaming itself. Each knowledge manifest uses an absolute first-party URL so the same image works in web, export, and MCP clients. Deploy app assets before changing the knowledge manifests. The ten-character hash in each filename makes the existing immutable asset cache safe.

These are third-party game marketing images. Source locations and rights holders remain with their respective publishers; placing files in the app does not grant a license. Verify that rehosting is permitted for the intended use before merging or deploying.

| Game | Source image | Stored file |
| --- | --- | --- |
| bloodborne | https://bettergaming.dev/assets/game-art/bloodborne-77a417a96b.jpg | `public/assets/game-art/bloodborne-77a417a96b.jpg` |
| dark-souls | https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/570940/header.jpg | `public/assets/game-art/dark-souls-e55c522e06.jpg` |
| dark-souls-2 | https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/335300/header.jpg | `public/assets/game-art/dark-souls-2-caf0621326.jpg` |
| dark-souls-3 | https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/374320/header.jpg | `public/assets/game-art/dark-souls-3-27220371fb.jpg` |
| demons-souls | https://image.api.playstation.com/vulcan/img/rnd/202011/1717/GemRaOZaCMhGxQ9dRhnQQyT5.png | `public/assets/game-art/demons-souls-25b2d0e1d8.jpg` |
| elden-ring | https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1245620/header.jpg | `public/assets/game-art/elden-ring-d46402528e.jpg` |
| final-fantasy-resonance | https://www.jp.square-enix.com/tgs26/assets/img/FFRS-02_Z1e5noS.webp | `public/assets/game-art/final-fantasy-resonance-279c7fed57.webp` |
| phantom-blade-zero | https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/4115450/7f882f889630270d3d3fb93825ac6f55b55e7a6c/header.jpg | `public/assets/game-art/phantom-blade-zero-087dbb4dbf.jpg` |
| sekiro | https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/814380/header.jpg | `public/assets/game-art/sekiro-1a7309b8ce.jpg` |

Bloodborne was resized to 900 px wide; Demon’s Souls was resized to 600 px. Other source files were kept at their original dimensions. The image media types match their file extensions.
