# Brand marks

Each file here is the vendor's own published file, unmodified, retrieved 2026-12-09.
`node scripts/build-brand-logos.mjs` turns them into `app/components/brand/logos.generated.ts`.
Sopee uses them only to name the service an integration connects to (nominative use), never
as its own branding. Trademarks belong to their owners.

| File | Mark | Source |
|---|---|---|
| slack.svg | Slack mark (2019) | https://a.slack-edge.com/1f40066/marketing/img/nav/logo.svg, served on slack.com |
| teams.svg | Microsoft Teams (2025) | Microsoft, from microsoft.com/microsoft-365; copy at https://commons.wikimedia.org/wiki/File:Microsoft_Office_Teams_(2025–present).svg |
| sharepoint.svg | Microsoft SharePoint (2025) | Microsoft, from microsoft.com/microsoft-365; copy at https://commons.wikimedia.org/wiki/File:Microsoft_Office_SharePoint_(2025–present).svg |
| word.svg | Microsoft Word (2025) | Microsoft, from microsoft.com/microsoft-365; copy at https://commons.wikimedia.org/wiki/File:Microsoft_Office_Word_(2025–present).svg |
| notion.svg | Notion icon | https://www.notion.com/front-static/shared/logos/block-sticker.svg (notion.com's own favicon) |
| confluence.svg | Confluence icon (2024 Atlassian brand) | `@atlaskit/logo` 23.3.3 `confluence/icon`, Atlassian's own logo package (Apache-2.0), CSS variables resolved to their defaults |
| google-drive.svg | Google Drive (2026) | https://www.gstatic.com/images/branding/productlogos/drive_2026/v2/web/192px.svg |
| google-meet.svg | Google Meet (2026) | https://www.gstatic.com/images/branding/productlogos/meet_2026/v2/web/192px.svg |
| google-calendar.svg | Google Calendar (2026) | https://www.gstatic.com/images/branding/productlogos/calendar_2026/v2/web/192px.svg |
| google-docs.svg | Google Docs (2026) | https://www.gstatic.com/images/branding/productlogos/docs_2026/v2/web/192px.svg |
| zoom.png | Zoom "zm" app icon | https://developers.zoom.us/favicon.ico, the 128×128 frame. Zoom publishes no vector of this icon. |

## Usage terms to clear before launch

- **Zoom** requires written permission to use its marks (brand@zoom.us).
- **Google**: follow the Google brand guidelines (https://about.google/brand-resource-center/); no endorsement implied.
- **Microsoft**: the Microsoft trademark and brand guidelines allow referring to its products by name and icon; no endorsement implied.
- **Slack, Notion, Atlassian**: their brand pages allow showing the mark to name an integration; don't alter it.

To update a mark, replace the file with the vendor's new one, update this table and the
`SOURCES` map in the script, then run the script.
