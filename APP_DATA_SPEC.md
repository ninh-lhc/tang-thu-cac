# APP_DATA_SPEC — Đặc tả dữ liệu đầu vào Tàng Thư Các

Tài liệu này mô tả đúng cấu trúc mã nguồn hiện tại (không phải schema tưởng tượng). Một AI soạn bách khoa thư truyện chữ phải bám các khóa, nhãn và cú pháp dưới đây thì dữ liệu mới vào được app mà không bị parser bỏ qua hoặc ghi đè sai chỗ.

Nguồn đối chiếu chính:

- `src/MasterEngines.js` — thể loại, tab mặc định, `fieldsTemplate`, khóa trường `f_*`.
- `src/lib/entityNoteTemplateVi.js` — khung Markdown ghi chép khi tạo / lưu thẻ.
- `src/lib/renderEntityNotesMarkdown.jsx`, `src/lib/entityNotesTextCleanup.js`, `src/lib/entityNotesSemantics.js` — Markdown được render.
- `src/lib/ttcDataBlock.js`, `docs/TTC_QUERY.md` — khối JSON `ttc-data` trong ghi chép.
- `src/lib/statusHierarchyParser.js`, `src/lib/forceQuickDisplayParse.js`, `src/lib/forceOrgTypeInfer.js` — chuỗi cấp bậc / địa bàn.
- `src/lib/buildEntityLinkMap.js`, `src/lib/retiredWikiAliases.js`, `src/lib/entityWikiLookup.js` — liên kết `[[Tên]]`.
- `src/useAppMotCuaCapNhat.js`, `src/MasterUtils.jsx` (`analyzeTextWithAI`), `src/appNhatKyVaGoiThe.js` — dán văn bản tự do qua AI.
- `src/useAppNovelCrud.js`, `src/dataMigration.js` — object truyện.
- `src/lib/entityMembers.js`, `src/lib/entityMemberKind.js`, `src/lib/milestoneLabels.js` — thẻ con và mốc thời gian.

---

## 1. ĐỊNH DẠNG ĐẦU VÀO (INPUT FORMAT)

App không có một file import duy nhất. Có bốn cửa nhận dữ liệu. Cửa nào cũng lưu được nếu đúng hợp đồng của cửa đó.

### 1.1. Bốn cửa nhận dữ liệu

| Cửa | Người dùng làm gì | Định dạng app nhận | Parser quyết định | Kết quả lưu |
| --- | --- | --- | --- | --- |
| Form «Khởi tạo / Tạo thẻ» | Gõ tên và từng ô trường | Form. Mỗi ô là một chuỗi. Không YAML, không JSON. | Không parse văn bản dài. Gán thẳng vào `dynamicData[fieldId]`. | Một object thẻ trong `novel.data[lonId][nhoId].entities[]`. |
| «Ghi chép chi tiết» | Dán hoặc gõ vào ô soạn thảo của một thẻ đã có | Markdown thuần. Không có YAML frontmatter. | `cleanupEntityNotesText` rồi lưu nguyên chuỗi vào `entity.info`. Preview dùng renderer Markdown. Khối fence `ttc-data` được `JSON.parse`. | `entity.info` (string). Khối `ttc-data` không ghi đè `dynamicData`. |
| «Một cửa» — tab Tạo thẻ | Chọn mục sưu tập, dán đoạn mô tả | Văn xuôi tự do (plain text). | Gửi Gemini. Schema trả về là JSON: `name` (string), `processedText` (string, có `[[...]]`), và mỗi `field.id` trong `fieldsTemplate` của mục đang chọn cũng là string. App chỉ nhận các khóa có trong template. | `name`, `dynamicData`, `rawText`. `info` để trống lúc tạo. |
| «Một cửa» — nhật ký đọc | Dán nhật ký theo chương | Văn xuôi tự do. | Gemini trả mảng `suggestions[]` với `kind` = `new_entity` hoặc `milestone` hoặc `update_profile`. Mọi chuỗi trong gợi ý này bị cấm `[[...]]`. App gỡ ngoặc wiki bằng `stripWikiBracketSyntax` trước khi lưu. | Thẻ mới / mốc / `fieldPatches` vào `dynamicData`. |

Không có importer Markdown hàng loạt để tạo nhiều thẻ từ một file. Không có parser YAML frontmatter. Ký tự `#` ở đầu dòng là tiêu đề Markdown (`#`, `##`, `###`), không phải hashtag gắn thẻ.

### 1.2. Object thẻ sau khi lưu (hợp đồng lưu trữ)

Khi tạo thẻ, app đẩy object có đúng các khóa sau (các khóa khác chỉ xuất hiện nếu người dùng dùng tính năng tương ứng):

| Khóa | Kiểu | Bắt buộc khi tạo | Mặc định lúc tạo | Ý nghĩa |
| --- | --- | --- | --- | --- |
| `id` | String | Có (app sinh) | `generateId('ent')` | Định danh nội bộ. Không gõ tay khi dán văn bản. |
| `name` | String | Có | Rỗng thì app từ chối lưu, hoặc AI điền `Chưa đặt tên` rồi vẫn chặn lưu nếu giữ nguyên câu đó | Tên chính. App chạy `toDisplayTitleCase` trước khi lưu từ form / Một cửa. |
| `avatar` | String | Không | `""` | URL ảnh hoặc `local_image:<tên file>` trong thư mục `images/` của truyện. |
| `rawText` | String | Không | `""` | Bản thảo mô tả lúc tạo. Không phải ghi chép chi tiết. Wiki `[[...]]` bị gỡ ở cửa Một cửa. |
| `status` | String | Không | Chuỗi `f_status` nếu có, không thì không set | Bản sao hiển thị của trạng thái. Đọc fallback khi `dynamicData.f_status` trống. |
| `dynamicData` | Object | Có (có thể rỗng) | `{}` | Mọi trường hồ sơ. Giá trị form và AI là string. Khóa = `field.id`. |
| `info` | String | Không | `""` | Toàn bộ Markdown ghi chép chi tiết. |
| `milestones` | Array | Không | `[]` | Mốc timeline. Xem mục 3.22. |
| `images` | Array of String | Không | `[]` | URL hoặc `local_image:...` thêm sau. |
| `members` | Array of Object | Không | Không có khóa cho đến khi thêm thẻ con | Hồ sơ con nhúng trong thẻ. Xem mục 3.21. |
| `memberFieldLabels` | Object | Không | Không có | Ghi đè nhãn 4 cột thẻ con. |
| `memberPanelTitle` | String | Không | Không có. UI mặc định `Thẻ con` | Tiêu đề panel thẻ con. |
| `mapParentId` | String | Không | Không có | Id thẻ cha trên cây bản đồ. Quan hệ bằng id, không bằng tên. |
| `wikiLinkOptOuts` | Array | Không | `[]` | Metadata editor: chỗ người dùng cố ý không bọc wiki. |
| `wikiRetiredAliases` | Array of String | Không | Không có | Biệt danh đã bỏ, để `[[tên cũ]]` không khớp mờ về thẻ này. |

Bucket chứa thẻ:

```json
{
  "overview": "",
  "entities": []
}
```

Đường dẫn: `novel.data[<id tab lớn>][<id tab con>]`.

`dynamicData` thắng mọi nguồn khác khi đọc trường:

1. Nếu `dynamicData` có khóa đó (kể cả chuỗi rỗng) thì dùng giá trị đó.
2. Nếu không, dùng khóa cùng tên trong fence `ttc-data` của `info`.
3. Nếu vẫn không: `f_status` lấy `entity.status`; `f_title` lấy `entity.title` rồi `entity.name`; `f_desc` lấy `entity.description` rồi `entity.info`.

Vì bước 1 thắng bước 2, muốn danh sách và AUTO đọc đúng giá trị thì phải điền form (hoặc để AI Một cửa ghi `dynamicData`). Fence `ttc-data` chỉ được TTC-Query đọc khi khóa đó chưa có trên `dynamicData`.

### 1.3. Khung Markdown ghi chép (parser hiển thị + khung app tự sinh)

`buildEntityNoteTemplate` sinh đúng khung sau. Renderer nhận diện các dòng này. Dán vào ô Ghi chép chi tiết thì `cleanupEntityNotesText` giữ heading, list, quote, bảng, fence code.

```text
# Thông tin chi tiết

> Xóa dòng không cần, thêm dòng cần bổ sung.

- **Danh xưng / Tên gọi:** [[<name>]
- **<nhãn trường 1>:** <giá trị hoặc để trống sau dấu hai chấm>
- **<nhãn trường 2>:** <giá trị>

# Ghi chú

[[Tên nhân vật]] (37) ?
```

Quy tắc sinh khung (`entityNoteTemplateVi.js`):

- Dòng tiêu đề đúng `# Thông tin chi tiết` (một dấu `#`, không phân biệt hoa thường khi tìm lại khối này).
- Nếu `name` khác rỗng: một bullet `- **Danh xưng / Tên gọi:** [[<name>]]`.
- Mỗi trường trong `fieldsTemplate` một bullet `- **<label>:** <value>` nếu `dynamicData[id]` có chữ, hoặc `- **<label>:**` nếu trống.
- Nếu `f_status` trùng nguyên văn một trường khác thì bỏ bullet của `f_status` để không lặp.
- Sau khối chi tiết là `# Ghi chú` rồi một dòng gợi ý `[[Tên nhân vật]] (37) ?`.
- Khi lưu form, app chỉ thay khối từ `# Thông tin chi tiết` đến ngay trước `# Ghi chú` (hoặc `# AUTO` nếu không có `# Ghi chú`). Phần từ `# Ghi chú` trở đi được giữ. Không thấy `# Thông tin chi tiết` thì app không đụng vào `info`.

Dòng này là ghi chú cho người soạn, không phải lệnh parser: `> Xóa dòng không cần, thêm dòng cần bổ sung.`

### 1.4. Quy tắc regex / nhận diện từng loại dòng trong ghi chép

Chuẩn hóa trước khi phân loại (`entityNotesTextCleanup.js`):

- `\r\n` và `\r` thành `\n`.
- NBSP `\u00a0` và `\u202f` thành dấu cách.
- Ký tự zero-width `\u200b`–`\u200d` và BOM `\ufeff` bị xóa.
- Tab thành hai dấu cách.
- Nhiều dấu cách liên tiếp trên cùng một dòng chữ thường bị gộp một dấu cách.
- Dấu cách đứng ngay trước `,.;:!?` bị xóa.
- Đoạn văn thường bị ngắt dòng giữa chừng được gộp bằng một dấu cách. Dòng sau không bị gộp vào bullet nếu nó bắt đầu bằng heading, quote, ảnh, `«`, `[[`, hoặc `|`.
- Fence bắt đầu bằng dòng trim ` ``` ` được giữ nguyên từng dòng cho đến fence đóng. JSON trong ` ```ttc-data ` vì vậy không bị gộp thành một dòng.

Phân loại dòng (sau khi trim phải):

| Mẫu | Regex / điều kiện | Kết quả |
| --- | --- | --- |
| Ngăn cách | `^(?:-{3,}\|{3,}\|_{3,})$` trên cả dòng | Một dòng `---` |
| Ảnh cả dòng | `^!\[(.*?)\]\((.*?)\)$` | Ảnh Markdown |
| Tiêu đề | `^(#{1,3})\s+(.*)$` | Chỉ `#`, `##`, `###`. Bốn dấu `#` trở lên không phải heading của renderer này |
| Mục lớn đánh số | `^\*\*(\d+)\.\s(.+?)\*\*$` | Khối `**1. Tiêu đề**` |
| Bullet | `^(\s*)[-*]\s+(.*)$` | Danh sách `-` hoặc `*` |
| Danh sách số | `^(\s*)(\d+)\.\s+(.*)$` | `1. ` |
| Quote / callout | `^\s*>\s?(.*)$` | Dòng `>` |
| Callout | Dòng quote khớp `^\[!([A-Z_-]+)\](?:\s+(.*))?$` | Khối callout. Role viết hoa |
| Nhãn đậm | `^\*\*((?:(?!\*\*).)+?[:：])\*\*(?:\s+|$)([\s\S]*)$` | `- **Nhãn:** giá trị` |
| Nhãn thường | `^((?:(?!\*\*).)+?[:：])\s*([\s\S]*)$` và dòng không chứa `**`, phần trước dấu `:` không chứa `(` hoặc `（` | `Nhãn: giá trị` |
| Bảng | Dòng bảng GFM: bắt đầu và kết thúc bằng `|`, dòng kế là dòng `|---|` | Bảng. Ô giữ `[[wiki]]`, `**đậm**`, xuống dòng trong ô khi sửa bằng modal |
| Footer AUTO | `^\(?\s*(?:Tự động cập nhật theo|Tu dong cap nhat theo)\b` | Dòng hệ thống, không sửa tay |

Trong bullet, phần sau nhãn vẫn là Markdown inline. `[[Tên]]` trong giá trị vẫn là wiki link.

### 1.5. Inline được renderer ghi chép hỗ trợ

| Cú pháp | Ý nghĩa |
| --- | --- |
| `**văn bản**` | Đậm |
| `*văn bản*` | Nghiêng |
| `~~văn bản~~` | Gạch ngang |
| `==văn bản==` | Tô nền |
| `<u>văn bản</u>` | Gạch chân |
| `[color=#c084fc]văn bản[/color]` | Màu chữ. Trong bullet, có `[color=` thì renderer tắt chế độ tách địa chỉ theo ngoặc đơn |
| `[[Tên thẻ]]` | Wiki. Xem mục 4 |
| `> [!NOTE] Tiêu đề` rồi các dòng `> ` | Callout |

Màu preset (không bắt buộc, chỉ là nút UI):

| id | Nhãn | Mã màu |
| --- | --- | --- |
| `emphasis` | Nhấn mạnh | `#f59e0b` |
| `concept` | Khái niệm | `#60a5fa` |
| `warning` | Cảnh báo | `#f87171` |
| `relation` | Quan hệ | `#818cf8` |
| `milestone` | Mốc | `#34d399` |

Callout role hợp lệ (chữ trong `[!...]`):

`NOTE`, `WARNING`, `KEY`, `ABSTRACT`, `SUMMARY`, `DEFINITION`, `LAYERS`, `RELATION`, `EXAMPLE`, `CONCLUSION`, `INFO`, `TIP`, `IMPORTANT`, `CAUTION`, `ERROR`.

Alias Obsidian được map trước khi tra role:

| Alias | Role nội bộ |
| --- | --- |
| `FAQ` | `DEFINITION` |
| `QUESTION` | `KEY` |
| `QUOTE` | `NOTE` |
| `BUG` | `ERROR` |
| `SUCCESS` | `EXAMPLE` |

Role không có trong bảng thì khối quote vẫn hiện, nhưng không có style callout riêng.

### 1.6. Fence `ttc-data` (JSON nằm trong Markdown)

Đặt trong `entity.info`:

````markdown
```ttc-data
{
  "f_status": "Kim Đan"
}
```
````

Parser `parseTtcDataBlocksFromMarkdown`:

- Chỉ nhận fence mà ngôn ngữ sau ` ``` ` là đúng `ttc-data` (không phân biệt hoa thường).
- Phần thân phải là JSON object (không phải mảng, không phải chuỗi). `JSON.parse` duy nhất. Không eval.
- Thân dài hơn 65536 ký tự thì bỏ cả block, không ném lỗi.
- Tối đa 200 khóa. Khóa phải khớp `^[\w.-]{1,64}$` (chữ, số, `_`, `.`, `-`). Khóa sai bị bỏ, các khóa đúng vẫn giữ.
- Nhiều fence: gộp phẳng. Fence sau ghi đè khóa trùng.
- JSON hỏng: bỏ block đó, các block khác vẫn parse. App không văng lỗi.
- Giá trị được giữ đúng kiểu JSON (string, number, boolean, array, object). Form và AI thì luôn ghi string vào `dynamicData`. Muốn một khóa có cùng mặt chữ ở cả hai nơi, hãy dùng string trong `ttc-data`.
- Chuỗi wiki trong JSON là chuỗi thường, ví dụ `"[[Hỏa Cầu]]"`. Query không biến nó thành object.

Fence `ttc-query` là câu truy vấn đọc, không phải dữ liệu thẻ. Từ khóa: `VIEW TABLE` hoặc `VIEW LIST`, `FROM entity`, `WHERE` nối bằng `AND`, `SELECT`, `SORT field ASC` hoặc `SORT field DESC`, `LIMIT` (mặc định 50, tối đa 500). Giá trị `type` trong WHERE là id tab con, không phải nhãn tiếng Việt.

### 1.7. Chuỗi trạng thái / địa bàn mà AUTO tách

Hai bộ tách khác nhau. Đừng trộn nếu muốn AUTO Thế lực và AUTO Bản đồ cùng đọc đúng.

**A. `splitStatusHierarchyTokens` / `parseStatusHierarchy`** — dùng cho quan hệ thế lực và ghi chú AUTO.

Tách khi gặp:

- dấu `-` mà ký tự ngay trước hoặc ngay sau là khoảng trắng (` - ` hoặc `- ` hoặc ` -`);
- dấu `–` (U+2013) hoặc `—` (U+2014), không cần khoảng trắng.

Không tách dấu gạch giữa chữ không có khoảng trắng (`Kim-Đan` là một token). Mỗi token bị gỡ `[[` và `]]`.

`parseStatusHierarchy` trả về object chỉ khi còn ít nhất một token địa điểm:

- 3 token trở lên: `categoryLabel` = token 0, `rankLabel` = token 1, `chain` = phần còn lại.
- Đúng 2 token: `categoryLabel` = `""`, `rankLabel` = token 0, `chain` = token 1.
- 0 hoặc 1 token, hoặc `chain` rỗng: trả `null`.

Ví dụ hợp lệ: `Gia Tộc - Bát Cấp Thế Lực - Băng Thiên Đại Lục - Việt Long Tinh`.

Kết quả: `categoryLabel` = `Gia Tộc`, `rankLabel` = `Bát Cấp Thế Lực`, `chain` = [`Băng Thiên Đại Lục`, `Việt Long Tinh`].

**B. `splitMapHierarchyTokens`** — dùng cho `f_vi_tri` và chuỗi bản đồ.

Tách theo regex:

```text
\s*(?:[·•>→»|/]|\s-\s|\s–\s|\s—\s)\s*
```

Tức là `·`, `•`, `>`, `→`, `»`, `|`, `/`, hoặc gạch ngang có khoảng trắng hai bên.

**C. Chuỗi ghép «Gợi ý nhanh» thế lực** (`composeForceQuickDisplayLine`):

```text
<Loại> · <Hệ cấp bậc> · <Cấp bậc> · <Địa chỉ>
```

Dấu nối là ` · ` (space, U+00B7, space). Phần trống bị bỏ. `extractForceQuickRankLabel` gỡ loại, hệ, và các token địa chỉ đã biết khỏi chuỗi này để lấy lại phần cấp bậc.

**D. Chuỗi ghép bản đồ** (`composeMapTemplateDisplayLine`):

Nối các trường trong `fieldsTemplate` bằng ` · `, bỏ `f_alias` và `f_status`. Ngay trước `f_vi_tri` chèn «Đặc tính địa vực» (state UI, không có `field.id` riêng). Token trùng sau khi bỏ dấu được gộp.

### 1.8. Biệt danh và mốc chương trong văn bản

`f_alias` tách bằng regex `[,/|()]`. Mỗi mảnh phải dài từ 2 đến 80 ký tự thì mới thành tên wiki. Mảnh ngắn hơn hoặc dài hơn bị bỏ khỏi bản đồ link, nhưng chuỗi gốc vẫn lưu nguyên trong `dynamicData.f_alias`.

Dòng gợi ý trong ghi chú (không phải field):

```text
[[Tên nhân vật]] (37) ?
```

`(37)` là số chương người đọc tự ghi. Ký tự cuối là nhãn mốc, xem bảng ở mục 3.22. Các giá trị đúng: `?`, `!`, `!!`, `...`, `x`. Ở đây `...` là token «Xuyên suốt», gồm đúng ba dấu chấm, không phải chỗ lược văn.

### 1.9. Cửa AI «Một cửa» — hợp đồng JSON Gemini phải trả

`analyzeTextWithAI` dựng schema động:

| Khóa | Kiểu JSON | Khi nào có |
| --- | --- | --- |
| `name` | STRING | Luôn |
| `avatar` | STRING | Luôn. App tạo thẻ từ Một cửa vẫn ghi `avatar: ""` và không lấy URL AI trả về ở bước `hubSaveCreateEntity` |
| `processedText` | STRING | Chỉ mode thường, không có ở mode `quick` |
| `<mỗi field.id của mục>` | STRING | Có. Mô tả của khóa là `field.label` |

App chỉ copy những khóa trùng `fieldsTemplate` vào `dynamicData`. Khóa lạ bị bỏ. Chuỗi rỗng bị bỏ (`if (result && result[f.id])`).

Nhật ký (`analyzeReadingJournalWithAI`) mỗi phần tử:

| Khóa | Kiểu | Dùng khi |
| --- | --- | --- |
| `kind` | STRING | `new_entity` hoặc `milestone` hoặc `update_profile` |
| `tabLonId` | STRING | Id tab lớn có thật trong `tabsConfig` |
| `tabNhoId` | STRING | Id tab con `viewType: "collection-track"` |
| `suggestedName` | STRING | `new_entity` |
| `draftRawText` | STRING | Mô tả thẻ mới. Cấm `[[` |
| `entityHint` | STRING | Tên thẻ đã có, cho `milestone` và `update_profile` |
| `chapter` | NUMBER | Chương của mốc. Âm hoặc NaN thì dùng chương ngữ cảnh |
| `eventText` | STRING | Nội dung mốc. Cấm `[[` |
| `profileNote` | STRING | Ghi chú hồ sơ. Cấm `[[` |
| `fieldPatches` | ARRAY | `{ fieldId, fieldLabel, value }` toàn string. Ưu tiên `fieldId` đúng id trong template |
| `why` | STRING | Một câu |

`new_entity` từ nhật ký tạo thẻ với `dynamicData: {}`. Muốn có trường thì dùng `update_profile` với `fieldPatches`, hoặc cửa Tạo thẻ.

### 1.10. Việc dán không được làm

- Không mở đầu ghi chép bằng `--- YAML ---`. App không đọc frontmatter.
- Không dùng `#tag` để phân loại. `#` là heading.
- Không nhét URL ảnh vào `fieldPatches` của nhật ký. Ảnh để người dùng gắn trên thẻ (`avatar`, `images`).
- Không viết `[[...]]` trong văn bản đưa vào nhật ký AI. Cửa Tạo thẻ thì `processedText` được phép có `[[Tên]]`, nhưng `rawText` lưu xuống sẽ bị gỡ ngoặc.
- Không đặt một đoạn văn dài vào `f_status` nếu muốn AUTO tách cấp và địa bàn. `f_status` là nhãn ngắn hoặc chuỗi token ngăn bởi ` - `.

---

## 2. DANH SÁCH THỰC THỂ (ENTITIES)

App không có enum class `Character` / `Skill` / `Equipment`. Loại của một thẻ là cặp id tab:

- `lonId` = id tab lớn = field ảo `lonId` và `parentFolder`.
- `nhoId` = id tab con = field ảo `type` và `nhoId`.
- `folderPath` = `` `${lonId}/${nhoId}` ``.

`viewType` của tab chứa thẻ luôn là `collection-track`. Tab `tong-quan` không chứa entities.

Ba lớp id dưới đây là kho mặc định trong `INITIAL_TABS_CONFIG` và `DEFAULT_FIELDS_MAP`. Truyện «Tiên Hiệp» trong `src/data/bundledGenreTabsTemplates.json` dùng lại các khóa trường này, có thể đổi `id` tab con (ví dụ nhân vật chính là `thien-menh-chi-tu` nhưng vẫn `autoSyncRole: "nhan-vat-chinh"` và cùng các `f_*`).

### 2.1. Tab lớn mặc định

| id (`lonId`) | Nhãn | iconName | Vai trò |
| --- | --- | --- | --- |
| `tong-quan` | Tổng Quan | `BookOpen` | Cố định. Không có thẻ |
| `tu-luyen` | Tu Luyện | `Flame` | Hệ thống, cảnh giới, công pháp, thể chất |
| `nhan-vat` | Nhân Vật | `User` | Người |
| `the-luc` | Thế Lực | `Hexagon` | Tổ chức |
| `vu-khi` | Vũ Khí & Pháp Bảo | `Swords` | Trang bị / pháp bảo |
| `tai-nguyen` | Tài Nguyên & Địa Danh | `Map` | Bản đồ, đan dược, trận pháp |
| `the-gioi` | Thế Giới Quan | `Globe` | Mặc định không phải collection-track (`cau-truc` có `tabCon`, `quy-luat` không có `fieldsTemplate`). Không dùng làm nơi dán thẻ trừ khi người dùng đổi thành collection-track |

`iconName` hợp lệ khi AI sinh tab: `BookOpen`, `Flame`, `User`, `Hexagon`, `Swords`, `Map`, `Globe`, `ScrollText`. Giá trị khác bị đổi thành `ScrollText`.

### 2.2. Tab con mặc định và mã loại

| Nhóm | `lonId` | `nhoId` (`type`) | Nhãn | `autoSyncRole` app đoán |
| --- | --- | --- | --- | --- |
| Nhân vật chính | `nhan-vat` | `nhan-vat-chinh` | Nhân vật chính | `nhan-vat-chinh` |
| Đạo lữ | `nhan-vat` | `dao-lu` | Đạo lữ | `nhan-vat-lien-quan` |
| Nhân vật phụ | `nhan-vat` | `phu` | Nhân vật phụ | `nhan-vat-lien-quan` nếu nhãn/id khớp từ khóa đạo lữ, thân nhân, huynh đệ, đệ tử, sư phụ, bạn bè, bằng hữu. `phu` không nằm trong các từ đó nên có thể rơi về đoán theo tab cha `nhan-vat` |
| Kẻ thù | `nhan-vat` | `ke-thu` | Kẻ thù / Phản diện | Theo tab cha nhân vật |
| Tông môn | `the-luc` | `tong-mon` | Tông môn / Thánh địa | `the-luc` |
| Gia tộc | `the-luc` | `gia-toc` | Gia tộc | `the-luc` |
| Quốc gia | `the-luc` | `quoc-gia` | Quốc gia / Triều đại | `the-luc` |
| Pháp bảo | `vu-khi` | `phap-bao` | Pháp bảo / Vũ khí | Không có role AUTO riêng. Template `phap-bao` |
| Binh khí | `vu-khi` | `binh-khi` | Kho Binh Khí | Không có role AUTO riêng. Template `binh-khi` |
| Địa danh | `tai-nguyen` | `dia-danh` | Bản đồ / Bí cảnh | `ban-do` vì id là `dia-danh` |
| Đan dược | `tai-nguyen` | `dan-duoc` | Đan dược / Linh thảo | Không role riêng |
| Trận pháp | `tai-nguyen` | `tran-phap` | Trận pháp / Phù lục | Không role riêng |
| Hệ tu luyện | `tu-luyen` | `he-thong-tu-luyen` | Hệ thống tu luyện | `he-thong-tu-luyen` |
| Cảnh giới | `tu-luyen` | `canh-gioi` | Cảnh Giới | `canh-gioi-tu-vi` vì id/nhãn chứa `canh gioi` |
| Công pháp (kỹ năng) | `tu-luyen` | `cong-phap` | Công pháp / Bí thuật | Không role riêng. Template `cong-phap` |
| Thể chất | `tu-luyen` | `the-chat` | Thể chất / Huyết mạch | Không role riêng |

Tab cha chưa có trong bảng trên thì `DEFAULT_FIELDS_BY_PARENT`:

| `lonId` cha | Template đem ra |
| --- | --- |
| `nhan-vat` | `phu` |
| `the-luc` | `gia-toc` |
| `vu-khi` | `binh-khi` |
| `tai-nguyen` | `dan-duoc` |
| `tu-luyen` | `canh-gioi` |

Kho Hệ Thống (có trong `DEFAULT_FIELDS_MAP`, không nằm trong `INITIAL_TABS_CONFIG` gốc; truyện thể loại Hệ Thống mới có tab này):

| `nhoId` | Nhãn mẫu | Việc dùng |
| --- | --- | --- |
| `cua-hang` | Cửa hàng / vật phẩm | Vật phẩm, giá, điểm đổi |
| `nhiem-vu` | Nhiệm vụ | Quest |
| `goi-qua` | Gói quà | Reward |
| `loai-nhiem-vu` | Loại nhiệm vụ | Phân loại quest |
| `chuc-nang-he-thong` | Chức năng hệ thống | Panel / kỹ năng hệ thống |

Với thể loại Võng Du: `GENRES` có mặt chữ `Võng Du`, nhưng không có `tabsConfig` riêng trong `bundledGenreTabsTemplates.json` (file đó chỉ có `Tiên Hiệp`, `Hệ Thống`, `Hệ Thống||Tiên Hiệp`). Truyện Võng Du mới tạo sẽ dùng `INITIAL_TABS_CONFIG` trừ khi người dùng sinh tab bằng AI. Ánh xạ bách khoa thư sang kho mặc định:

| Khái niệm bách khoa | Tab để tạo thẻ | `nhoId` |
| --- | --- | --- |
| Nhân vật | Nhân Vật | `nhan-vat-chinh` hoặc `phu` hoặc `dao-lu` hoặc `ke-thu` |
| Kỹ năng / công pháp / chiêu thức | Tu Luyện | `cong-phap` |
| Trang bị / vũ khí / pháp bảo | Vũ Khí & Pháp Bảo | `phap-bao` hoặc `binh-khi` |
| Vật phẩm cửa hàng (nếu người dùng đã tạo tab Hệ Thống) | tab cửa hàng của truyện đó | `cua-hang` |

`guessFieldsByLabel` chỉ chạy khi tab chưa có `fieldsTemplate`. Nó chuẩn hóa tiếng Việt bỏ dấu rồi so khớp. Thứ tự khớp là thứ tự trong code (khớp trước thì dừng):

| Regex trên chuỗi đã bỏ dấu | Template |
| --- | --- |
| `nhan vat chinh\|chu nhan\|protagonist\|main char` | `nhan-vat-chinh` |
| `dao lu\|ban dong hanh\|dong doi\|bang huu\|ba vo\|tinh lang` | `dao-lu` |
| `ke thu\|phan dien\|ac nhan\|dich thu\|dich nhan\|boss` | `ke-thu` |
| `nhan vat\|npc\|phu\|de tu\|su phu\|nguoi\|character` | `phu` |
| `tong mon\|thanh dia\|mon phai\|tong phai\|bang hoi\|giao` | `tong-mon` |
| `gia toc\|dong ho\|gia dinh\|toc` | `gia-toc` |
| `quoc gia\|trieu dai\|de quoc\|vuong quoc\|thanh pho\|vuong trieu` | `quoc-gia` |
| `the luc\|to chuc\|lien minh\|phe` | `tong-mon` |
| `phap bao\|linh khi\|bao khi\|than khi\|than binh\|linh vu\|buu vat` | `phap-bao` |
| `vu khi\|binh khi\|kiem\|dao\|thuong\|cung\|kho vu\|kho binh` | `binh-khi` |
| `ban do\|bi canh\|dia danh\|dia diem\|canh\|dong\|nui\|song\|rung\|bien\|dao\|thanh\|toa\|cung` | `dia-danh` |
| `dan duoc\|linh thao\|duoc lieu\|thuoc\|nguyen lieu\|linh tuoc` | `dan-duoc` |
| `tran phap\|phu luc\|phu tran\|ket gioi\|troc tran` | `tran-phap` |
| `he thong tu\|con duong tu\|dao tu` | `he-thong-tu-luyen` |
| `canh gioi\|cap bac\|tang\|realm\|level` | `canh-gioi` |
| `cong phap\|bi thuat\|ky nang\|tuyet chieu\|chieu thuc\|bi kip` | `cong-phap` |
| `the chat\|huyet mach\|linh can\|thien phu\|hoa mach` | `the-chat` |
| `cua hang\|shop\|vat pham\|item\|hang hoa` | `cua-hang` |
| `nhiem vu\|quest\|mission\|task\|su vu\|dai ly\|danh sach nhiem` | `nhiem-vu` |
| `goi qua\|phan thuong\|reward\|qua tang\|bao\|gift\|kho bau he` | `goi-qua` |
| `loai nhiem\|loai nhiem vu\|kieu nhiem\|phan loai nhiem` | `loai-nhiem-vu` |
| `he thong\|thong tin he\|chuc nang\|system\|skill\|ky nang he\|panel\|giao dien he` | `chuc-nang-he-thong` |

Id trường người dùng tự thêm dùng gạch ngang (`f-xxx`). Id kho dùng gạch dưới (`f_xxx`). `isStockTemplate` đúng khi mọi id khớp `^f_`.

Hai trường app luôn cố gắng gắn thêm khi resolve template (trừ khi tắt):

| id | Nhãn đúng từng chữ | Khi nào không gắn |
| --- | --- | --- |
| `f_alias` | `Biệt danh / tên khác (phẩy, / hoặc \| — cùng liên kết wiki với tên chính)` | `wikiAliasInTemplate: false` |
| `f_muc_luc_danh_sach` | `Mục lục danh sách (AUTO)` | `autoListOutlineFieldId` resolve ra chuỗi rỗng (`__off__`) |

`f_muc_luc_danh_sach` được chèn ngay trước `f_alias`.

### 2.3. `autoSyncRole` (cấu hình tab, không phải loại thẻ)

| value | Nhãn UI |
| --- | --- |
| `""` | Tự nhận diện |
| `khong-tu-dong` | Tắt auto |
| `the-luc` | Thế lực |
| `ban-do` | Bản đồ |
| `he-thong-tu-luyen` | Hệ thống tu luyện |
| `canh-gioi-tu-vi` | Cảnh giới tu vi |
| `nhan-vat-chinh` | Nhân vật chính |
| `nhan-vat-lien-quan` | Nhân vật liên quan |

Giá trị khác bị chuẩn hóa thành `""` (coi như tự nhận diện).

### 2.4. Loại hình thế lực do `classifyOrgType` suy ra

Đây là chuỗi app gán khi đồng bộ, không phải dropdown bắt người dùng chọn. Hàm đọc chuỗi đã bỏ dấu, thay mọi cụm không phải chữ/số bằng space, rồi kiểm tra theo đúng thứ tự:

| Điều kiện trên chuỗi đã bỏ dấu | Chuỗi trả về |
| --- | --- |
| chứa `de quoc` hoặc `quoc gia` hoặc `trieu` | `Đế Quốc` |
| chứa `chung toc` | `Chủng Tộc` |
| chứa `gia toc` | `Gia Tộc` |
| chứa `hoc vien` | `Học Viện` |
| có từ `cap` và cụm `the luc` | `Thế Lực Khác` |
| chứa `the luc khac` | `Thế Lực Khác` |
| chứa `tong mon` hoặc `to chuc` hoặc `the luc` | `Tông Môn` |
| chứa `thuong minh` hoặc `thuong hoi` | `Thương Minh` |
| không khớp mục nào | `Thế Lực Khác` |

`inferOrgTypeFromContext` thử lần lượt: giá trị trường type, `f_loai_to_chuc`, `f_loai`, `f_to_chuc`, `f_title`, nhãn tab con, id tab con. Gặp kết quả khác `Thế Lực Khác` thì dừng. Nếu vẫn không, đoán từ slug tab (`de-quoc`, `chung-toc`, `tong-mon`, `gia-toc`, `hoc-vien`, `thuong-minh`, `thuong-hoi`, `the-luc-khac`).

### 2.5. Thể loại truyện và theme (metadata truyện, không phải loại thẻ)

`GENRES` đúng từng chuỗi:

`Tiên Hiệp`, `Huyền Huyễn`, `Ngôn Tình`, `Hệ Thống`, `Trọng Sinh & Xuyên Không`, `Đô Thị`, `Vô Hạn Lưu`, `Võng Du`, `Khoa Huyễn`, `Mạt Thế`, `Đồng Nhân`, `Lịch Sử`, `Linh Dị`.

Theme:

| id | Nhãn |
| --- | --- |
| `theme-tien-hiep` | Tiên Hiệp (Vàng Hổ Phách) |
| `theme-huyen-huyen` | Huyền Huyễn (Tím Tinh Tú) |
| `theme-ngon-tinh` | Ngôn Tình (Đỏ Hồng) |
| `theme-he-thong` | Hệ Thống (Xanh Neon) |
| `theme-trong-sinh` | Trọng Sinh (Xanh Ngọc Bích) |
| `theme-do-thi` | Đô Thị (Xanh Lam) |
| `theme-vo-han-luu` | Vô Hạn Lưu (Cam Đỏ Lửa) |

Mặc định lúc tạo truyện: `theme-tien-hiep`.

Tiến trình truyện trên form:

`Đang đọc`, `Hoàn thành`, `Tạm ngưng`.

Mặc định trong code tạo form là `Dang doc` (không dấu). `sanitizeMetadataItem` nếu thiếu status thì ghi `Đang đọc`. Hãy ghi một trong ba giá trị có dấu của form.

Hương vị preset bản đồ theo thể loại (`resolveMapFieldPresetFlavor`), kiểm tra theo thứ tự:

| Thể loại đã bỏ dấu chứa | flavor |
| --- | --- |
| `do thi` | `urban` |
| `tien hiep` hoặc `huyen huyen` | `cultivation` |
| `khoa huyen` | `scifi` |
| `mat the` | `survival` |
| `ngon tinh` hoặc `linh di` | `urban` |
| `vo han luu` hoặc `vong du` | `urban` |
| `lich su` hoặc `dong nhan` | `urban` |
| `he thong` | `urban` |
| còn lại | `cultivation` |

Danh sách seed loại địa danh và thang cấp trong code hiện là mảng rỗng. Placeholder chỉ là ví dụ UI, không phải enum bắt buộc. Ví dụ Tiên Hiệp trên UI: `Giới · Tôn giới`, `Tiên tinh · Vương giới`.

---

## 3. SCHEMA DỮ LIỆU CHI TIẾT

Mọi trường trong các bảng dưới đây có cùng hợp đồng, trừ khi dòng đó nói khác:

| Mục | Quy tắc |
| --- | --- |
| Kiểu trên form, AI, `dynamicData` | String |
| Bắt buộc | Không. Chỉ `name` của thẻ là bắt buộc để bấm lưu |
| Mặc định | `""` (khóa có thể vắng mặt trong `dynamicData`) |
| Enum | Không có, trừ các bảng enum ghi riêng ở mục 2.4, 2.5, 3.21, 3.22. Chữ gợi ý trong cột «Cách ghi» là quy ước để AUTO tách được, không phải danh sách cấm giá trị khác |
| Id khóa | Đúng từng ký tự, kể cả `f_` |

Ngoài các trường riêng của từng loại, resolve template còn thêm `f_muc_luc_danh_sach` và `f_alias` (mục 2.2).

### 3.1. Khóa dùng chung mọi thẻ

| Field key | Nhãn khi không có template riêng | Kiểu | Bắt buộc | Mặc định |
| --- | --- | --- | --- | --- |
| `f_status` | Cảnh giới / Trạng thái | String | Không | `""` |
| `f_title` | Danh hiệu / Phân loại | String | Không | `""` |
| `f_desc` | Mô tả đặc trưng | String | Không | `""` |
| `f_alias` | Biệt danh / tên khác (phẩy, / hoặc \| — cùng liên kết wiki với tên chính) | String | Không | `""` |
| `f_muc_luc_danh_sach` | Mục lục danh sách (AUTO) | String | Không | `""` |

`f_alias`: nhiều tên, ngăn bằng `,` hoặc `/` hoặc `|` hoặc ngoặc `()`. Mỗi tên 2–80 ký tự thì thành mục tiêu của `[[tên đó]]`.

`f_muc_luc_danh_sach`: chuỗi mục lục cho thẻ danh sách AUTO. La Mã (`I`, `II`) là mục lớn. `1`, `1.1` là mục con. Không có enum.

### 3.2. Nhân vật chính — template `nhan-vat-chinh`

Tab: `nhan-vat` / `nhan-vat-chinh`. Role: `nhan-vat-chinh`. AUTO đọc khóa `status` → `f_status`.

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi để liên kết đọc được |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Cảnh giới | String | Không | `""` | Nhãn ngắn, ví dụ `Kim Đan Sơ Kỳ`. Không viết đoạn văn |
| `f_title` | Danh hiệu | String | Không | `""` | Danh hiệu ngắn |
| `f_linh_can` | Linh Căn / Thiên Phú | String | Không | `""` | Tên linh căn. Nếu muốn thành link, ghi chép dùng `[[Tên linh căn]]` và thẻ linh căn phải tồn tại với đúng `name` |
| `f_the_chat` | Thể Chất | String | Không | `""` | Tên thể chất |
| `f_cong_phap` | Công Pháp chính (trong `DEFAULT_FIELDS_MAP`) hoặc `Công Pháp` (trong `INITIAL_TABS_CONFIG` của riêng tab này) | String | Không | `""` | Tên công pháp. Hai nguồn lệch nhau ở chữ ` chính`. Tab tạo từ `INITIAL_TABS_CONFIG` dùng nhãn `Công Pháp`. `DEFAULT_FIELDS_MAP` và template Tiên Hiệp bundle dùng `Công Pháp chính` |
| `f_vu_khi` | Pháp Bảo | String | Không | `""` | Tên pháp bảo |
| `f_to_chuc` | Thế Lực / Tông Môn | String | Không | `""` | Tên thế lực. AUTO không parse id. Muốn link thì ghi chép dùng `[[Tên thế lực]]` |
| `f_desc` | Tính cách | String | Không | `""` | Một cụm ngắn, không phải cả tiểu sử |

Trong `INITIAL_TABS_CONFIG`, tab `nhan-vat-chinh` không có bullet riêng khác ngoài bảng trên. `f_alias` và `f_muc_luc_danh_sach` vẫn được resolve thêm.

### 3.3. Đạo lữ — template `dao-lu`

Tab: `nhan-vat` / `dao-lu`. Role: `nhan-vat-lien-quan`. AUTO: `relation` → `f_quan_he`, `status` → `f_status`.

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Cảnh giới | String | Không | `""` | Nhãn cảnh giới ngắn |
| `f_title` | Danh hiệu | String | Không | `""` | Danh hiệu |
| `f_linh_can` | Linh Căn / Thiên Phú | String | Không | `""` | Tên |
| `f_the_chat` | Thể Chất | String | Không | `""` | Tên |
| `f_cong_phap` | Công Pháp chính | String | Không | `""` | Tên công pháp |
| `f_quan_he` | Quan hệ với chủ nhân | String | Không | `""` | Một cụm. Quy ước trong `QUY_CHUAN_AUTO_SYNC_VI.md`: `Đạo lữ`, `Thân nhân`, `Huynh đệ`, `Đệ tử`, `Sư đồ`, `Bạn bè`. App không từ chối chữ khác |
| `f_desc` | Tính cách | String | Không | `""` | Cụm ngắn |

### 3.4. Nhân vật phụ — template `phu`

Tab: `nhan-vat` / `phu`. Cũng là template mặc định của cả cha `nhan-vat`.

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Cảnh giới | String | Không | `""` | Nhãn ngắn |
| `f_title` | Danh hiệu | String | Không | `""` | Danh hiệu |
| `f_to_chuc` | Thế lực | String | Không | `""` | Tên thế lực |
| `f_vai_tro` | Vai trò trong cốt truyện | String | Không | `""` | Một cụm |
| `f_desc` | Đặc điểm | String | Không | `""` | Cụm ngắn |

### 3.5. Kẻ thù — template `ke-thu`

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Cảnh giới | String | Không | `""` | Nhãn ngắn |
| `f_title` | Danh hiệu | String | Không | `""` | Danh hiệu |
| `f_to_chuc` | Thế lực | String | Không | `""` | Tên thế lực |
| `f_dong_luc` | Động lực / Mục tiêu | String | Không | `""` | Một câu ngắn |
| `f_vu_khi` | Pháp Bảo | String | Không | `""` | Tên pháp bảo |
| `f_desc` | Tính cách | String | Không | `""` | Cụm ngắn |

### 3.6. Tông môn — template `tong-mon`

Tab: `the-luc` / `tong-mon`. Role: `the-luc`. AUTO: `status` → `f_status` (fallback id `f_cap`), `location` → `f_dia_ban` (fallback `f_vi_tri`), `type` → `f_title` (fallback `f_loai_to_chuc`, `f_loai`, `f_to_chuc`).

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Cấp bậc | String | Không | `""` | Hoặc một hạng ngắn (`Bát Cấp Thế Lực`), hoặc cả chuỗi `Loại - Hạng - Địa điểm - Địa điểm` để `parseStatusHierarchy` tách. Ví dụ `Tông Môn - Bát Cấp Thế Lực - Huyết Giới - Huyết Hoàng Địa` |
| `f_title` | Chính / Tà | String | Không | `""` | Cụm phân loại. `classifyOrgType` cũng đọc trường này nếu không có `f_loai_to_chuc` |
| `f_cap` | Quy mô | String | Không | `""` | Cụm quy mô, ví dụ `Quy mô lớn` |
| `f_dia_ban` | Địa bàn | String | Không | `""` | Chuỗi gần tới xa, tách bằng ` - ` hoặc ` · ` hoặc ` > `. Ví dụ `Huyết Giới - Huyết Hoàng Địa` |
| `f_desc` | Đặc trưng | String | Không | `""` | Cụm ngắn |

Hạng số AUTO nhận từ `parseRankNumber` (chuỗi đã bỏ dấu):

| Mẫu | Số hạng |
| --- | --- |
| `thien de` | 1 |
| `dia de` | 2 |
| `dai de` | 3 |
| `de gia` | 4 |
| `thien ton` | 11 |
| `dia ton` | 12 |
| `dai ton` | 13 |
| `ton gia` | 14 |
| `thien vuong` | 21 |
| `dia vuong` | 22 |
| `dai vuong` | 23 |
| `vuong gia` | 24 |
| có cụm 1–3 chữ số | chính số đó |
| `bat` hoặc `tám` | 8 |
| `tam` hoặc `ba` | 3 |
| `that` hoặc `bay` | 7 |
| `luc` hoặc `sau` | 6 |
| `ngu` hoặc `nam` | 5 |
| `tu` hoặc `bon` | 4 |
| `nhi` hoặc `hai` | 2 |
| `nhat` hoặc `mot` | 1 |
| `cuu` hoặc `chin` | 9 |
| `thap` hoặc `muoi` | 10 |

`Bất Cấp` (regex `bất cấp`) bị coi là vượt hạng, không lấy số 8. `Bat Cap` không dấu thì ra 8.

Nếu không khớp, hàm trả `NaN` và AUTO không xếp số.

### 3.7. Gia tộc — template `gia-toc`

Cùng khóa và nhãn với tông môn (`f_status` Cấp bậc, `f_title` Chính / Tà, `f_cap` Quy mô, `f_dia_ban` Địa bàn, `f_desc` Đặc trưng). Khác ở `nhoId` = `gia-toc`. Chuỗi trạng thái nên mở đầu bằng `Gia Tộc` để `classifyOrgType` ra `Gia Tộc`.

Ví dụ chuỗi đúng parser: `Gia Tộc - Bát Cấp Thế Lực - Băng Thiên Đại Lục - Việt Long Tinh`.

### 3.8. Quốc gia — template `quoc-gia`

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Cấp bậc | String | Không | `""` | Cùng ngữ pháp chuỗi mục 3.6. Mở đầu `Đế Quốc` hoặc `Quốc Gia` hoặc chữ có `trieu` thì phân loại thành `Đế Quốc` |
| `f_title` | Thể chế | String | Không | `""` | Cụm thể chế |
| `f_dia_ban` | Địa bàn | String | Không | `""` | Chuỗi địa bàn |
| `f_lanh_dao` | Lực lượng cầm đầu | String | Không | `""` | Tên người hoặc tổ chức |
| `f_desc` | Đặc điểm | String | Không | `""` | Cụm ngắn |

Template này không có `f_cap`.

### 3.9. Pháp bảo — template `phap-bao` (trang bị)

Tab: `vu-khi` / `phap-bao`.

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Phẩm cấp | String | Không | `""` | Phẩm ngắn. Quy ước tài liệu auto-sync: giữ một thang ổn định trong cả truyện, ví dụ `Linh`, `Huyền`, `Địa`, `Thiên`. Không có enum trong code |
| `f_title` | Loại pháp bảo | String | Không | `""` | Loại, ví dụ `Kiếm` |
| `f_chu` | Chủ nhân | String | Không | `""` | Tên người. Link nằm ở ghi chép: `[[Tên người]]` |
| `f_linh_the` | Linh thể / Tinh linh | String | Không | `""` | Có trong `DEFAULT_FIELDS_MAP`. `INITIAL_TABS_CONFIG` của tab `phap-bao` không khai báo khóa này. Nếu tab được tạo từ initial config thì form không có ô này cho đến khi resolve/merge thêm |
| `f_desc` | Công năng & Hiệu quả | String | Không | `""` | Cụm công năng. Tiểu sử dài để trong `# Ghi chú` |

### 3.10. Binh khí — template `binh-khi`

Tab: `vu-khi` / `binh-khi`. Đây cũng là template mặc định của cha `vu-khi`.

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Phẩm cấp | String | Không | `""` | Phẩm ngắn |
| `f_title` | Loại vũ khí | String | Không | `""` | Loại |
| `f_chu` | Chủ nhân | String | Không | `""` | Tên chủ |
| `f_linh_the` | Linh thể / Tinh linh | String | Không | `""` | Tên linh thể |
| `f_desc` | Công năng | String | Không | `""` | Cụm ngắn |

### 3.11. Địa danh — template `dia-danh`

Tab: `tai-nguyen` / `dia-danh`. Role: `ban-do`. AUTO: `title` → `f_title`, `status` → `f_status`, `parent_path` → `f_vi_tri` (fallback `f_dia_ban`).

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Mức nguy hiểm | String | Không | `""` | Hoặc mức ngắn, hoặc chuỗi ghép ` · ` do form bản đồ sinh: loại, quy mô, đặc tính, vị trí |
| `f_title` | Loại địa danh | String | Không | `""` | Ví dụ UI: `Giới`, `Tiên tinh`, `Đại lục`, `Thành phố`, `Hành tinh`, `Căn cứ`. Không bắt enum |
| `f_he_gioi_ban_do` | Quy Mô Địa Vực | String | Không | `""` | Ví dụ UI: `Tôn giới`, `Vương giới`, `Đế giới`. Code cũ cũng đọc `f_he_phan_cap` nếu khóa này trống khi suy đặc tính |
| `f_vi_tri` | Vị trí | String | Không | `""` | Chuỗi cha, gần tới xa hoặc trong ra ngoài, cùng một kiểu ngăn trong suốt tab. Tách bằng `splitMapHierarchyTokens`. Khi tạo thẻ con trên cây, app ghi `f_vi_tri` = `name` của thẻ cha và `mapParentId` = id cha |
| `f_co_duyen` | Kho báu / Cơ duyên | String | Không | `""` | Tên kho báu hoặc cơ duyên |
| `f_desc` | Mô tả | String | Không | `""` | Cụm ngắn |

Quan hệ cây: `mapParentId` là id thẻ cha. Kéo vào chính nó hoặc vào con của nó thì app từ chối.

### 3.12. Đan dược — template `dan-duoc`

Mặc định của cha `tai-nguyen`.

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Phẩm cấp | String | Không | `""` | Phẩm ngắn |
| `f_title` | Loại | String | Không | `""` | Loại đan / thảo |
| `f_cong_dung` | Công dụng | String | Không | `""` | Cụm công dụng |
| `f_nguyen_lieu` | Nguyên liệu | String | Không | `""` | Tên liệu, có thể nhiều tên cách nhau bằng dấu phẩy (không có parser riêng ngoài việc lưu cả chuỗi) |
| `f_desc` | Điều kiện sử dụng | String | Không | `""` | Cụm điều kiện |

### 3.13. Trận pháp — template `tran-phap`

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Phẩm cấp | String | Không | `""` | Phẩm ngắn |
| `f_title` | Loại | String | Không | `""` | Loại trận |
| `f_tac_dung` | Tác dụng | String | Không | `""` | Cụm tác dụng |
| `f_dieu_kien` | Điều kiện triển khai | String | Không | `""` | Cụm điều kiện |
| `f_desc` | Hạn chế | String | Không | `""` | Cụm hạn chế |

### 3.14. Công pháp / kỹ năng — template `cong-phap`

Tab: `tu-luyen` / `cong-phap`. Đây là thực thể «Kỹ năng» của kho Tiên Hiệp và của cây mặc định khi truyện Võng Du chưa có tab riêng.

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Cảnh giới yêu cầu | String | Không | `""` | Cảnh giới hoặc phẩm ngắn, ví dụ `Kim Đan` hoặc `Thiên giai` |
| `f_title` | Phân loại | String | Không | `""` | Ví dụ `Công pháp`, `Bí thuật`, `Kỹ năng chủ động` |
| `f_loai` | Thuộc tính | String | Không | `""` | Quy ước tài liệu, không ép code: `Băng`, `Hỏa`, `Phong`, `Lôi`, `Mộc`, `Thủy`, `Thổ`, `Âm`, `Dương` |
| `f_cap` | Phẩm giai | String | Không | `""` | Ví dụ `Trung phẩm`, `Thiên giai` |
| `f_desc` | Công năng | String | Không | `""` | Một câu công năng. Diễn giải dài để ở `# Ghi chú` |

### 3.15. Thể chất — template `the-chat`

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Cấp độ | String | Không | `""` | Cấp ngắn |
| `f_title` | Phân loại | String | Không | `""` | Phân loại |
| `f_loai` | Nguồn gốc | String | Không | `""` | Nguồn gốc |
| `f_desc` | Đặc điểm | String | Không | `""` | Cụm đặc điểm |

### 3.16. Hệ thống tu luyện — template `he-thong-tu-luyen`

Role: `he-thong-tu-luyen`. AUTO: `status` → `f_status`, `alias` → `f_alias`.

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Số cấp bậc | String | Không | `""` | Chuỗi ngắn để ghép với cảnh giới. Có thể là số viết bằng chữ |
| `f_title` | Loại hệ thống | String | Không | `""` | Tên loại |
| `f_nguon_goc` | Nguồn gốc | String | Không | `""` | Nguồn |
| `f_dac_trung` | Đặc trưng nổi bật | String | Không | `""` | Cụm |
| `f_desc` | Điều kiện tu luyện | String | Không | `""` | Cụm điều kiện |

Tên thẻ (`name`) phải trùng cách cảnh giới ghi «thuộc hệ thống», hoặc đặt tên gọi khác vào `f_alias`.

### 3.17. Cảnh giới — template `canh-gioi`

Role: `canh-gioi-tu-vi`. AUTO đọc `status` → `f_status` để tách hệ thống và thứ tự. Tab có chữ `canh gioi` còn được gắn alias wiki `<tên> Sơ Kỳ`, `<tên> Trung Kỳ`, `<tên> Hậu Kỳ`, `<tên> Viên Mãn`, `<tên> Đỉnh Phong`, `<tên> Sơ`, `<tên> Trung`, `<tên> Hậu`, `<tên> Đệ Nhất`, `<tên> Đệ Nhị`, `<tên> Đệ Tam`, `<tên> Đệ Tứ`, `<tên> Đệ Ngũ`, `<tên> Đệ Lục`, `<tên> Đệ Thất`, `<tên> Đệ Bát`, `<tên> Đệ Cửu`, `<tên> Đệ Thập`.

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Thuộc hệ thống | String | Không | `""` | Tên hệ thống, khớp `name` hoặc `f_alias` của thẻ hệ thống |
| `f_title` | Thứ tự / Cấp số | String | Không | `""` | Thứ tự, ví dụ `3` hoặc `Tầng ba` |
| `f_dieu_kien` | Điều kiện đột phá | String | Không | `""` | Cụm điều kiện |
| `f_dac_quyen` | Đặc quyền / Năng lực | String | Không | `""` | Cụm năng lực |
| `f_desc` | Đặc điểm nhận dạng | String | Không | `""` | Cụm nhận dạng |

### 3.18. Cửa hàng / vật phẩm hệ thống — template `cua-hang`

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Giá / Điểm đổi | String | Không | `""` | Giá viết bằng chữ hoặc số trong chuỗi, ví dụ `500 điểm` |
| `f_title` | Loại vật phẩm | String | Không | `""` | Loại |
| `f_cap` | Phẩm cấp | String | Không | `""` | Phẩm |
| `f_hieu_qua` | Hiệu quả / Công năng | String | Không | `""` | Cụm hiệu quả |
| `f_dieu_kien` | Điều kiện mở khóa | String | Không | `""` | Điều kiện |
| `f_desc` | Mô tả | String | Không | `""` | Cụm mô tả |

### 3.19. Nhiệm vụ — template `nhiem-vu`

| Field key | Nhãn đúng | Kiểu | Bắt buộc | Mặc định | Cách ghi |
| --- | --- | --- | --- | --- | --- |
| `f_status` | Độ khó | String | Không | `""` | Độ khó ngắn |
| `f_title` | Loại nhiệm vụ | String | Không | `""` | Loại |
| `f_phan_thuong` | Phần thưởng | String | Không | `""` | Tên thưởng |
| `f_dieu_kien` | Điều kiện hoàn thành | String | Không | `""` | Điều kiện |
| `f_thoi_han` | Thời hạn | String | Không | `""` | Hạn |
| `f_desc` | Mô tả | String | Không | `""` | Cụm mô tả |

### 3.20. Gói quà, loại nhiệm vụ, chức năng hệ thống

`goi-qua`:

| Field key | Nhãn đúng |
| --- | --- |
| `f_status` | Phẩm cấp |
| `f_title` | Loại gói |
| `f_noi_dung` | Nội dung bên trong |
| `f_dieu_kien` | Điều kiện nhận |
| `f_nguon` | Nguồn gốc |
| `f_desc` | Ghi chú |

`loai-nhiem-vu`:

| Field key | Nhãn đúng |
| --- | --- |
| `f_status` | Độ khó cơ bản |
| `f_title` | Phân loại |
| `f_phan_thuong` | Phần thưởng tiêu chuẩn |
| `f_dieu_kien` | Điều kiện kích hoạt |
| `f_desc` | Đặc trưng |

`chuc-nang-he-thong`:

| Field key | Nhãn đúng |
| --- | --- |
| `f_status` | Loại chức năng |
| `f_title` | Cấp độ / Tier |
| `f_nguon_goc` | Nguồn gốc hệ thống |
| `f_dieu_kien` | Điều kiện mở khóa |
| `f_desc` | Mô tả chi tiết |

Cả ba: mọi khóa là String, không bắt buộc, mặc định `""`.

### 3.21. Thẻ con — `entity.members[]`

Không phải thẻ độc lập. Không có `dynamicData`. Wiki `[[tên con]]` trỏ tới member nếu `name` hoặc `alias` khớp.

| Khóa | Kiểu | Bắt buộc | Mặc định | Ghi chú |
| --- | --- | --- | --- | --- |
| `id` | String | Có nếu muốn giữ identity | `generateId('mem')` khi chuẩn hóa thiếu id | |
| `kind` | String | Không | `person` | Enum bên dưới. Sai hoặc trống thì thành `person` |
| `name` | String | Nên có | `""` | Tên wiki. Cắt alias bằng `[,/|()]`, mỗi mảnh 2–80 ký tự |
| `alias` | String | Không | `""` | Cùng luật cắt với `f_alias` |
| `role` | String | Không | `""` | Nhãn mặc định cột: `Vai trò / loại` |
| `status` | String | Không | `""` | Nhãn mặc định cột: `Trạng thái` |
| `info` | String | Không | `""` | Markdown ghi chép riêng của thẻ con |
| `wikiLinkOptOuts` | Array | Không | `[]` | Mỗi phần tử `{ anchor, before, after }`. `before` giữ tối đa 40 ký tự cuối, `after` 40 ký tự đầu |
| `parentId` | String hoặc bỏ khóa | Không | Không ghi khóa nếu trống | Id member cha trong cùng mảng |
| `sortOrder` | Number (số nguyên) | Không | Không ghi khóa nếu không phải số hữu hạn | `Math.floor` |
| `wikiRetiredAliases` | Array of String | Không | Không có | Biệt danh đã nghỉ |

`kind` đúng từng chữ:

| id | Nhãn |
| --- | --- |
| `person` | Nhân vật |
| `asset` | Tài sản / tài nguyên |
| `org` | Thế lực phụ thuộc |
| `folder` | Nhóm / thư mục |
| `other` | Khác |

Nhãn cột mặc định (`memberFieldLabels`):

| Khóa | Nhãn |
| --- | --- |
| `name` | Tên |
| `alias` | Bí danh / tên khác |
| `role` | Vai trò / loại |
| `status` | Trạng thái |

### 3.22. Mốc timeline — `entity.milestones[]`

| Khóa | Kiểu | Bắt buộc | Mặc định | Ghi chú |
| --- | --- | --- | --- | --- |
| `id` | String | Có (app sinh) | `generateId('ms')` | |
| `chapter` | Number | Có khi thêm từ nhật ký | Chương ngữ cảnh nếu `chapter` không parse được số `>= 0` | Sắp tăng dần theo `chapter` |
| `event` | String | Có | Không lưu nếu rỗng | Nội dung. Có thể mở đầu bằng token nhãn |
| `snapshot` | Object | Không | `{}` | `{ avatar: string, dynamicData: object }` khi có đổi hình hoặc đổi trường tại mốc đó |
| `meta` | Object | Không | Không có | AUTO chủ sở hữu có thể ghi `meta.source = "auto-owner"`, `meta.itemWiki`, `meta.itemEntityId` |

`parseMilestoneLabel` đọc đầu `event`:

| id | Token đứng đầu (có thể viết trong ngoặc vuông) | Nghĩa |
| --- | --- | --- |
| `uncertain` | `?` hoặc `[?]` | Chưa rõ |
| `important` | `!` hoặc `[!]` | Quan trọng |
| `critical` | `!!` hoặc `[!!]` | Bước ngoặt |
| `ongoing` | `...` hoặc `[...]` | Xuyên suốt. Token là ba dấu chấm |
| `drop` | `x` hoặc `[x]` | Tạm bỏ |

Token dạng trần phải có ít nhất một khoảng trắng sau nó (`? Đột phá`). Token trong ngoặc không bắt buộc khoảng trắng nhưng app khi ghi lại dùng `[?] Đột phá`. Không khớp thì cả chuỗi là nội dung, `labelId` = null.

`[??]` cũng được regex ngoặc nhận (nhóm `\?\?|!!|!|\?|\.\.\.|x`) nhưng không có trong `MILESTONE_LABELS`, nên `labelId` vẫn null.

### 3.23. Object truyện (vỏ bọc, không phải thẻ bách khoa)

| Khóa | Kiểu | Bắt buộc | Mặc định | Enum / ghi chú |
| --- | --- | --- | --- | --- |
| `id` | String | Có | app sinh | |
| `title` | String | Có | Không lưu nếu rỗng | Title case |
| `author` | String | Không | `Vo Danh` rồi title case | |
| `genres` | Array of String | Không | `[]` hoặc một phần tử đầu danh sách thể loại | Mỗi phần tử nên thuộc `GENRES` mục 2.5 |
| `theme` | String | Không | `theme-tien-hiep` | Bảng theme mục 2.5 |
| `tags` | Array of String | Không | `[]` | Nhãn tự do, không parser |
| `chaptersRead` | Number | Không | `0` | `>= 0` |
| `chaptersTotal` | String | Không | `???` | `???` nghĩa là chưa biết. Parser số chương đọc chuỗi này ở chỗ tiến độ |
| `status` | String | Không | `Đang đọc` sau sanitize | `Đang đọc`, `Hoàn thành`, `Tạm ngưng` |
| `rating` | Number | Không | `0` | 0 đến 5, bước 0.5. `0` = chưa đánh giá |
| `review` | String | Không | `""` | Giới thiệu truyện |
| `ratingOpinion` | String | Không | `""` | Ý kiến kèm sao |
| `cover` | String | Không | `""` | URL hoặc `local_image:<file>` |
| `folderName` | String | Có trên đĩa | title đã xóa `\ / : * ? " < > \|` | |
| `data` | Object | Có | `{}` | `data[lonId][nhoId] = { overview, entities }` |
| `tabsConfig` | Array | Có | bản sao initial hoặc template thể loại | |
| `chapterCrossRefs` | Array | Không | `[]` | |
| `readingJournal` | Array | Không | `[]` | |
| `readingAnchorChapter` | Number | Không | Không có | Chương neo |
| `storageLayout` | String | Chỉ trên file manifest | `sharded` khi lưu thư mục | Trong bộ nhớ sau khi load thì data đã được ghép, cờ này không dùng để parse thẻ |

Một phần tử `tabsConfig` (tab lớn):

| Khóa | Kiểu | Bắt buộc |
| --- | --- | --- |
| `id` | String kebab-case | Có |
| `label` | String | Có |
| `iconName` | String | Không. Sai thì `ScrollText` |
| `subTabs` | Array | Có, có thể rỗng |
| `isFixed` | Boolean | Chỉ bắt buộc true với `tong-quan` |

Một tab con collection:

| Khóa | Kiểu | Bắt buộc | Ghi chú |
| --- | --- | --- | --- |
| `id` | String | Có | Chính là `type` của mọi thẻ trong tab |
| `label` | String | Có | |
| `viewType` | String | Có nếu muốn chứa thẻ | Đúng `collection-track` |
| `tabCon` | Array | Không | `[]` với collection |
| `fieldsTemplate` | Array of `{ id: string, label: string }` | Nên có | Thiếu hoặc ít hơn 2 trường khi sanitize AI thì app thêm `f_title` / `Tên / Danh xưng` và `f_desc` / `Mô tả` |
| `autoSyncRole` | String | Không | Enum mục 2.3 |
| `autoSyncFieldMap` | Object | Không | Khóa tùy role, giá trị là field id |
| `wikiAliasInTemplate` | Boolean | Không | `false` thì bỏ `f_alias` |
| `entityQuickEntry` | Object | Không | Tối đa 4 field id cho ô gợi ý. Không đưa `f_alias` vào lưới này |
| `memberFieldLabels` | Object | Không | Bốn khóa `name`, `alias`, `role`, `status` |
| `memberPanelTitle` | String | Không | |

`autoSyncFieldMap` theo role (khóa được phép, id mặc định):

| Role | Khóa map | defaultId | id ứng viên theo thứ tự |
| --- | --- | --- | --- |
| `the-luc` | `status` | `f_status` | `f_status`, `f_cap` |
| `the-luc` | `location` | `f_dia_ban` | `f_dia_ban`, `f_vi_tri` |
| `the-luc` | `type` | `f_title` | `f_title`, `f_loai_to_chuc`, `f_loai`, `f_to_chuc` |
| `ban-do` | `title` | `f_title` | `f_title` |
| `ban-do` | `status` | `f_status` | `f_status` |
| `ban-do` | `parent_path` | `f_vi_tri` | `f_vi_tri`, `f_dia_ban` |
| `he-thong-tu-luyen` | `status` | `f_status` | `f_status` |
| `he-thong-tu-luyen` | `alias` | `f_alias` | `f_alias` |
| `canh-gioi-tu-vi` | `status` | `f_status` | `f_status` |
| `nhan-vat-chinh` | `status` | `f_status` | `f_status` |
| `nhan-vat-lien-quan` | `relation` | `f_quan_he` | `f_quan_he` |
| `nhan-vat-lien-quan` | `status` | `f_status` | `f_status` |
| role trống hoặc lạ | `status` | `f_status` | `f_status`, `f_cap` |
| role trống hoặc lạ | `title` | `f_title` | `f_title`, `f_ten`, `f_loai` |
| `khong-tu-dong` | không có khóa |  | AUTO tắt |

### 3.24. Field ảo khi query (không ghi vào `dynamicData`)

| Field | Giá trị |
| --- | --- |
| `entity` | `entity.name` |
| `id` | `entity.id` |
| `type` | `nhoId` |
| `nhoId` | `nhoId` |
| `lonId` | `lonId` |
| `parentFolder` | cùng `lonId` |
| `folderPath` | `lonId/nhoId` |
| `folder` | cùng `folderPath` |

---

## 4. QUAN HỆ VÀ LIÊN KẾT (RELATIONSHIPS)

App không có bảng khóa ngoại kiểu SQL giữa các thẻ bách khoa. Có bốn cơ chế, dùng đúng cơ chế thì mối quan hệ mới sống.

### 4.1. Wiki `[[Tên]]` — liên kết bằng tên hiển thị

Cú pháp đúng: `[[` + tên + `]]`. Tên không xuống dòng (highlighter editor không ghép `[[` ở dòng này với `]]` ở dòng sau). Không lồng `[[` trong một link chưa đóng.

Tên bên trong phải trùng một trong các nguồn sau của một thẻ đã tồn tại:

1. `entity.name` (cả chuỗi, và từng mảnh nếu tên chứa `,` `/` `|` `(` `)`).
2. Từng mảnh của `entity.dynamicData.f_alias`, cùng bộ ngăn, mỗi mảnh dài 2–80 ký tự.
3. `member.name` và từng mảnh `member.alias`.
4. Với tab cảnh giới: `<name> ` cộng một hậu tố trong danh sách mục 3.17.
5. Tênsynthetic từ `f_status` / `f_vi_tri` do `buildSyntheticWikiNames` thêm vào bản đồ link (địa danh và chuỗi cấp). Không dựa vào mục này để đặt tên; hãy dùng `name` hoặc `f_alias`.

Lookup thử đúng hoa thường trước, rồi không phân biệt hoa thường, rồi vân tay bỏ dấu. Nếu nhiều thẻ trùng tên, app chọn theo ngữ cảnh (cùng `f_vi_tri`, cùng chuỗi cấp, cùng tên cha). Tên đã nằm trong `wikiRetiredAliases` không được khớp mờ về thẻ cũ.

Hệ quả khi soạn:

- Muốn nhân vật trỏ tới tông môn: trong ghi chép hoặc trong câu chữ của trường, viết `[[Huyết Linh Tông]]`, và thẻ tông môn phải có `name` đúng `Huyết Linh Tông` (hoặc alias đúng cụm đó).
- Giá trị `f_to_chuc` = `Huyết Linh Tông` không tự thành khóa ngoại. Nó chỉ là chuỗi. Link chỉ xuất hiện khi chuỗi đó nằm trong `[[ ]]` ở chỗ renderer chạy (ghi chép, một số ô bảng).
- Không ghi id thẻ vào `[[ ]]`. Id chỉ dùng cho `mapParentId`, `member.parentId`, `member.id`, `entity.id`.

### 4.2. Cây bản đồ — liên kết bằng id

`entity.mapParentId` = `id` của thẻ cha trong cùng `entities` của cùng tab. `f_vi_tri` là chuỗi tên cho người đọc và cho AUTO, song song với id. Tạo con từ cây thì app set cả hai: `mapParentId` và `f_vi_tri = tên cha`.

### 4.3. Thẻ con — nhúng, không phải thẻ khác tab

`members[]` nằm trong thẻ cha. `parentId` trỏ `id` của member khác trong cùng mảng. `[[tên member]]` mở quick-view member, đích vẫn là thẻ cha cộng `memberId`.

### 4.4. Chuỗi cấp và địa bàn — liên kết bằng chữ đã tách token

Thế lực không giữ `factionId`. AUTO Thế lực ↔ Bản đồ so khớp token địa bàn trong `f_status` hoặc `f_dia_ban` với `name` thẻ bản đồ.

Cảnh giới không giữ `systemId`. AUTO ghép `f_status` của cảnh giới với `name` hoặc `f_alias` của thẻ hệ thống.

Nhân vật liên quan không giữ `characterId`. Ô quan hệ là `f_quan_he` (chữ). Hồ sơ chữ trỏ sang người khác bằng `[[Tên nhân vật]]`.

### 4.5. Trùng tên

`findEquivalentEntityByName` nếu thấy thẻ tương đương thì không tạo thẻ mới. Cửa Một cửa gộp tên mới vào `f_alias` của thẻ cũ (nối bằng luật `mergeAliasText`) và chuyển sang tab Cập nhật. Vì vậy mỗi thực thể một `name` ổn định, có dấu. Tên gọi khác cho vào `f_alias`, không tạo thẻ thứ hai.

### 4.6. Chỗ nào được có `[[ ]]`, chỗ nào không

| Chỗ | `[[Tên]]` |
| --- | --- |
| `entity.info` và `member.info` | Được. Đây là chỗ liên kết chính |
| Ô bảng Markdown trong ghi chép | Được |
| `f_alias` | Không bọc ngoặc. Viết tên trần, ngăn bằng `,` `/` `\|` |
| `dynamicData` do form | Được gõ, nhưng form không biến chuỗi thành link cho đến khi ghi chép render |
| `rawText`, `draftRawText`, `eventText`, `profileNote`, `fieldPatches.value` của nhật ký AI | Cấm. App gỡ ngoặc trước khi lưu |
| `processedText` của cửa Tạo thẻ | AI được bọc, rồi app gỡ khi ghi `rawText` |

---

## 5. BỘ VÍ DỤ CHUẨN (GOLDEN EXAMPLES)

Ba mẫu dưới đây là văn bản dán vào ô **Ghi chép chi tiết** của một thẻ đã được tạo ở đúng tab. `cleanupEntityNotesText` giữ heading, bullet, quote và fence. Fence `ttc-data` là JSON hợp lệ, khóa khớp `^[\w.-]{1,64}$`, thân dưới 65536 ký tự, nên `parseTtcDataBlocksFromMarkdown` nhận đủ khóa và không ném lỗi.

Chúng không tự tạo thẻ. Tạo thẻ trước bằng form (chỉ cần điền Tên), mở Ghi chép chi tiết, dán cả khối, lưu.

Để danh sách thẻ và AUTO đọc đúng trường, hãy copy các giá trị string trong `ttc-data` vào ô form cùng id (vì `dynamicData` thắng `ttc-data`). Nhãn bullet trùng nhãn `fieldsTemplate` của tab kho mặc định, kể cả `f_alias` và `f_muc_luc_danh_sach` mà `resolveFieldsTemplate` gắn thêm.

Tên trong `[[ ]]` dài từ 2 đến 80 ký tự, một dòng, không xuống dòng giữa ngoặc.

### 5.1. Nhân vật

Tạo thẻ tên `Lạc Vân` trong tab `nhan-vat` / `nhan-vat-chinh`. Dán vào ghi chép:

```markdown
# Thông tin chi tiết

> Xóa dòng không cần, thêm dòng cần bổ sung.

- **Danh xưng / Tên gọi:** [[Lạc Vân]]
- **Cảnh giới:** Kim Đan Sơ Kỳ
- **Danh hiệu:** Kiếm Tử Vân Châu
- **Linh Căn / Thiên Phú:** Thiên Linh Căn hệ kiếm
- **Thể Chất:** Vân Kiếm Thể
- **Công Pháp chính:** [[Lạc Vân Kiếm Quyết]]
- **Pháp Bảo:** [[Vân Lạc Kiếm]]
- **Thế Lực / Tông Môn:** [[Huyết Linh Tông]]
- **Tính cách:** Lạnh, giữ chữ, không giết kẻ đã hàng
- **Mục lục danh sách (AUTO):** I
- **Biệt danh / tên khác (phẩy, / hoặc | — cùng liên kết wiki với tên chính):** Vân Kiếm, Kiếm Tử

# Ghi chú

[[Lạc Vân]] (37) ?

Lạc Vân là đệ tử nội môn của [[Huyết Linh Tông]]. Kiếm bên mình là [[Vân Lạc Kiếm]]. Công pháp nhập môn là [[Lạc Vân Kiếm Quyết]].

> [!NOTE] Ghi chú
> Quan hệ sư môn ghi tại chương 37, mức chưa chắc.

```ttc-data
{
  "f_status": "Kim Đan Sơ Kỳ",
  "f_title": "Kiếm Tử Vân Châu",
  "f_linh_can": "Thiên Linh Căn hệ kiếm",
  "f_the_chat": "Vân Kiếm Thể",
  "f_cong_phap": "Lạc Vân Kiếm Quyết",
  "f_vu_khi": "Vân Lạc Kiếm",
  "f_to_chuc": "Huyết Linh Tông",
  "f_desc": "Lạnh, giữ chữ, không giết kẻ đã hàng",
  "f_muc_luc_danh_sach": "I",
  "f_alias": "Vân Kiếm, Kiếm Tử"
}
```
```

Nếu tab này lấy nhãn từ `INITIAL_TABS_CONFIG` (nhãn công pháp là `Công Pháp`, không có chữ ` chính`), đổi đúng một bullet thành:

```markdown
- **Công Pháp:** [[Lạc Vân Kiếm Quyết]]
```

Khóa `f_cong_phap` trong `ttc-data` giữ nguyên. Chỉ nhãn in đậm đổi theo `fieldsTemplate` đang gắn trên tab.

Ô form tương ứng, từng chuỗi một:

| Ô | Chuỗi điền |
| --- | --- |
| Tên thẻ | `Lạc Vân` |
| `f_status` | `Kim Đan Sơ Kỳ` |
| `f_title` | `Kiếm Tử Vân Châu` |
| `f_linh_can` | `Thiên Linh Căn hệ kiếm` |
| `f_the_chat` | `Vân Kiếm Thể` |
| `f_cong_phap` | `Lạc Vân Kiếm Quyết` |
| `f_vu_khi` | `Vân Lạc Kiếm` |
| `f_to_chuc` | `Huyết Linh Tông` |
| `f_desc` | `Lạnh, giữ chữ, không giết kẻ đã hàng` |
| `f_muc_luc_danh_sach` | `I` |
| `f_alias` | `Vân Kiếm, Kiếm Tử` |

`[[Vân Kiếm]]` sẽ trỏ về thẻ này sau khi `f_alias` đã lưu, vì mảnh `Vân Kiếm` dài 2–80 ký tự.

### 5.2. Kỹ năng (công pháp)

Tạo thẻ tên `Lạc Vân Kiếm Quyết` trong tab `tu-luyen` / `cong-phap`. Dán:

```markdown
# Thông tin chi tiết

> Xóa dòng không cần, thêm dòng cần bổ sung.

- **Danh xưng / Tên gọi:** [[Lạc Vân Kiếm Quyết]]
- **Cảnh giới yêu cầu:** Kim Đan
- **Phân loại:** Công pháp
- **Thuộc tính:** Kiếm
- **Phẩm giai:** Thiên giai
- **Công năng:** Một kiếm khóa mạch, tiêu hao ít linh lực hơn kiếm quyết cùng phẩm
- **Mục lục danh sách (AUTO):** 1
- **Biệt danh / tên khác (phẩy, / hoặc | — cùng liên kết wiki với tên chính):** Vân Kiếm Quyết

# Ghi chú

[[Lạc Vân Kiếm Quyết]] là công pháp nhập môn của [[Lạc Vân]] tại [[Huyết Linh Tông]].

### Tầng luyện

1. Nhập môn: cảm kiếm khí trong kinh mạch.
2. Đại thành: một kiếm khóa mạch đối thủ cùng cảnh giới.
3. Viên mãn: kiếm khí không tán khi rời tay.

> [!DEFINITION] Định nghĩa
> - **Khái niệm:** Kiếm quyết lấy tốc độ khóa mạch làm chủ.
> - **Phạm vi:** Người từ Kim Đan trở lên.

```ttc-data
{
  "f_status": "Kim Đan",
  "f_title": "Công pháp",
  "f_loai": "Kiếm",
  "f_cap": "Thiên giai",
  "f_desc": "Một kiếm khóa mạch, tiêu hao ít linh lực hơn kiếm quyết cùng phẩm",
  "f_muc_luc_danh_sach": "1",
  "f_alias": "Vân Kiếm Quyết"
}
```
```

Ô form:

| Ô | Chuỗi điền |
| --- | --- |
| Tên thẻ | `Lạc Vân Kiếm Quyết` |
| `f_status` | `Kim Đan` |
| `f_title` | `Công pháp` |
| `f_loai` | `Kiếm` |
| `f_cap` | `Thiên giai` |
| `f_desc` | `Một kiếm khóa mạch, tiêu hao ít linh lực hơn kiếm quyết cùng phẩm` |
| `f_muc_luc_danh_sach` | `1` |
| `f_alias` | `Vân Kiếm Quyết` |

### 5.3. Trang bị (pháp bảo)

Tạo thẻ tên `Vân Lạc Kiếm` trong tab `vu-khi` / `binh-khi` (template này luôn có `f_linh_the`). Dán:

```markdown
# Thông tin chi tiết

> Xóa dòng không cần, thêm dòng cần bổ sung.

- **Danh xưng / Tên gọi:** [[Vân Lạc Kiếm]]
- **Phẩm cấp:** Thiên giai
- **Loại vũ khí:** Kiếm
- **Chủ nhân:** [[Lạc Vân]]
- **Linh thể / Tinh linh:** Vân Ảnh
- **Công năng:** Nuốt kiếm khí tán ra rồi trả về một đường sáng hẹp
- **Mục lục danh sách (AUTO):** 1.1
- **Biệt danh / tên khác (phẩy, / hoặc | — cùng liên kết wiki với tên chính):** Kiếm Vân Lạc

# Ghi chú

[[Vân Lạc Kiếm]] nhận chủ là [[Lạc Vân]] tại [[Huyết Linh Tông]]. Phẩm hiện tại là Thiên giai.

| Hạng | Điều kiện | Công năng |
| --- | --- | --- |
| Nhập môn | Kim Đan Sơ Kỳ | Chém một đường kiếm khí |
| Đại thành | Nguyên Anh | Khóa mạch cùng [[Lạc Vân Kiếm Quyết]] |

> [!KEY] Điểm chính
> Không tự rút linh lực khi chủ đã trọng thương.

```ttc-data
{
  "f_status": "Thiên giai",
  "f_title": "Kiếm",
  "f_chu": "Lạc Vân",
  "f_linh_the": "Vân Ảnh",
  "f_desc": "Nuốt kiếm khí tán ra rồi trả về một đường sáng hẹp",
  "f_muc_luc_danh_sach": "1.1",
  "f_alias": "Kiếm Vân Lạc"
}
```
```

Ô form tab `binh-khi`:

| Ô | Chuỗi điền |
| --- | --- |
| Tên thẻ | `Vân Lạc Kiếm` |
| `f_status` | `Thiên giai` |
| `f_title` | `Kiếm` |
| `f_chu` | `Lạc Vân` |
| `f_linh_the` | `Vân Ảnh` |
| `f_desc` | `Nuốt kiếm khí tán ra rồi trả về một đường sáng hẹp` |
| `f_muc_luc_danh_sach` | `1.1` |
| `f_alias` | `Kiếm Vân Lạc` |

Nếu thẻ nằm ở tab `phap-bao` tạo từ `DEFAULT_FIELDS_MAP`, nhãn bullet đổi thành `Loại pháp bảo` và `Công năng & Hiệu quả`. Khóa JSON vẫn là `f_title` và `f_desc`. Nếu tab `phap-bao` tạo từ `INITIAL_TABS_CONFIG` và chưa có ô `f_linh_the`, bỏ bullet `Linh thể / Tinh linh` và bỏ khóa `f_linh_the` khỏi form; có thể giữ khóa đó trong `ttc-data` vì query vẫn đọc được.

Ba tên `Lạc Vân`, `Lạc Vân Kiếm Quyết`, `Vân Lạc Kiếm` phải là ba thẻ khác nhau thì các `[[ ]]` trong ba bài mới trỏ đúng. `Huyết Linh Tông` cần một thẻ thế lực cùng tên nếu muốn link đó điều hướng được. Thiếu thẻ đích thì renderer vẫn hiện chữ, không ném lỗi.
