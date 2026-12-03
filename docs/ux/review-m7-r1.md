# M7-R1 visual check — D150

Scoped coordinator review, 2026-12-03. The four `32-admin-vacancies-header-vertical-crypto` images were inspected at desktop and phone widths in light and dark themes. Full shared-screen QA and hosted CI remain separate gates.

| Before                                                                                             | After                                                                                                                          | Why                                                                           |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Vacancy vertical selection appeared in the header and filter bar; phone header lacked the control. | One compact header filter appears on both layouts, without overlapping the brand, theme or account controls.                   | D150 defines one location on each viewport.                                   |
| Gallery registered desktop-only header captures.                                                   | The four reviewed variants cover desktop/phone and both themes; captions describe filtering without a fixture-dependent count. | New phone states must be reviewable and the gallery must resolve every image. |

- Existing urgency styling remains visually distinct in light/dark; this slice does not restyle the table or inspector.
- The diff adds no animation or timing changes. The existing deferred menu behavior remains; rejected-chunk retry and held-chunk behavior have passing browser evidence.
- The 320 px unknown-vertical/clearing checks passed. Full touch/keyboard matrix completion is still pending; these captures do not establish physical-phone acceptance.
- Worst-case review is limited to the existing automated width/unknown-value scenarios; no new demo surface or unrelated fixture was added.
