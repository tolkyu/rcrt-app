# Delegated invitations · User stories (D210)

> **Status: confirmed by the owner on 2026-12-24 (D210),** with the recommended answers G1–G5. The texts of §4 are shown to the owner for approval before merge.
> Criteria marked **(G1)…(G5)** follow the decided answers in §5.
> Replaces, once approved: the "non-Admin → 404" criteria of STORY-ROLE-05-1 and -05-3 (`docs/stories/phase-1.md`), only for the cases below.

## 1. Who may invite whom

| Inviter (switch on)        | May invite      | Verticals                                            |
| -------------------------- | --------------- | ---------------------------------------------------- |
| Admin (always, no switch)  | any role        | any (unchanged)                                      |
| Head Recruiter             | Рекрутер        | the one vertical they head (D106)                    |
| Head HR                    | HR              | each vertical where they are Head HR (D108)          |
| Both head roles            | Рекрутер and HR | each role only in the verticals of its own head role |
| Anyone else, or switch off | nobody          | —                                                    |

| Action on an invitation                       | Admin | Inviter with the right       | Others |
| --------------------------------------------- | ----- | ---------------------------- | ------ |
| See                                           | all   | own only                     | no     |
| Resend, revoke                                | all   | own only                     | no     |
| «Запросити знову» after revoke                | yes   | own, if they revoked it (G2) | no     |
| Change email or roles, deactivate, reactivate | yes   | no                           | no     |

"Own" = the person's latest invitation was sent by this inviter. If the Admin changes the email or invites again, it stops being own.

## 2. Stories

### STORY-ROLE-05-9: Admin gives and removes the invite right

As an **Admin** (all verticals), I want to switch «Може запрошувати» on for a Head, so that new team members are invited without me.

**Acceptance criteria**

- Given an active user with Head Recruiter or Head HR, When I open the card, Then I see the switch, off by default, with the roles and verticals it covers.
- Given I switch it on, Then the person gets the «Запрошення» section from their next action.
- Given I switch it off, or remove the last head role, or deactivate the person, Then the right ends from their next action.
- Given the right ended, When the role is given back or the user is reactivated, Then the switch stays off.
- Given one of two head roles (or one Head HR vertical) is removed, Then the right stays for the remaining pairs only.
- Given invitations still pending in a lost pair, When the right ends or narrows, Then they are revoked in the same step and the confirmation shows their number (G1). Accepted accounts are not touched.
- (negative) A user without a head role (Recruiter, HR, Team Lead, Finance, Admin) has no switch; a direct request is refused and changes nothing.
- (negative) A Head, with or without the right, cannot switch it on for anyone, including themselves → 404.
- (negative) Admin without verified 2FA → `MFA_REQUIRED`.

**Data:** user id, on/off, card version. **Events:** right granted / removed on the user history and audit, with actor; each automatic revocation has its own record with the reason. **Notifications, statistics:** none.
**Edge cases:** two Admins change the switch → the second gets the stale-card conflict; a pending (not yet accepted) Head can have the switch, it works after acceptance.

### STORY-ROLE-05-10: Head invites a team member

As a **Head Recruiter** (or **Head HR**) in my vertical, I want to invite a Recruiter (or HR), so that they can start without the Admin.

**Acceptance criteria**

- Given the right, When I open «Запрошення» → «Запросити», Then I enter full name and email, and can select only allowed role@vertical pairs; a single possible pair is preselected.
- Given a valid form, Then a user with status «Запрошено» is created, the email goes to the invitee, the link lasts 72 h, and my list shows the invitation. Sent 24.12.2026 10:00 Kyiv → «Діє до» 27.12.2026 10:00.
- Given the email fails, Then the invitation stays and I see the «не надіслано» message; I can resend.
- Given `HEAD_RECRUITER@Гемблінг` + `RECRUITER@Крипто`, Then I can invite Рекрутер in Гемблінг only.
- Given `HEAD_RECRUITER@Гемблінг` + `HEAD_HR@Крипто`, Then Рекрутер@Гемблінг and HR@Крипто are allowed; Рекрутер@Крипто and HR@Гемблінг are refused.
- (negative) No screen, response or audit view available to me contains the link or token.
- (negative) Forged request with another vertical, another role (Admin, Finance, a Head, Team Lead), a global role, an empty set, or one allowed plus one forbidden pair → the whole request is refused; no user, no email; audited as denied.
- (negative) Switch off, right removed while the form is open, or no head role → 404, nothing created.
- (negative) Recruiter, HR, Team Lead, Finance → no menu item; API 404.
- (negative) Email already belongs to anyone I do not manage (active, pending, revoked, deactivated, any vertical) → one message «E-DUP» (§4); no name, status, role, vertical, id, «Показати в списку» or «Активувати знову» (G3).
- (negative) Email of my own invitation → «E-OWN» with a link to it.
- (negative) More than 20 sends (new, resend, again) in 24 h → refused with «E-LIMIT» (G3).

**Data:** full name (2–100), email (normalised, ≤ 254), role@vertical pairs, inviter. **Validation:** role and vertical scope and the right are re-checked at the moment of saving.
**Notifications:** invitation email with the inviter's name (§4). The Admin gets an in-app notification for every such invitation; built in Phase 5, not in these stories (D212).
**Events:** `user.invited` with the inviter as actor, on the user history and audit. **Statistics:** none.
**Edge cases:** two inviters, or inviter and Admin, use one email at once → one succeeds, the other gets the duplicate message; Admin switches off during sending → whichever is saved first wins, never an invitation saved after the switch-off; existing person needs one more role or vertical → Admin only (G5).

### STORY-ROLE-05-11: Head tracks, resends and revokes own invitations

As a **Head** with the right, I want to see and manage the invitations I sent, so that a lost or wrong one does not need the Admin.

**Acceptance criteria**

- Given my list, Then it shows only own invitations: name, email, role · vertical, status («Запрошено», «Прострочене», «Прийнято», «Відкликано»), sent, valid until. No last sign-in, 2FA or history.
- Given a pending or expired own invitation, When I press «Надіслати повторно», Then a new 72 h link goes and the old one stops working.
- Given a pending own invitation, When I press «Відкликати» and confirm, Then the link stops working.
- Given I revoked it, When I press «Запросити знову», Then a new link goes to the same email (G2).
- Given a wrong email, Then I revoke and invite the correct address; the wrong record stays «Відкликано» for the Admin.
- Given the person accepted, Then the row stays «Прийнято» with no actions; later deactivation or role changes are not shown.
- (negative) Another inviter's or the Admin's invitation, also in my vertical, including another Head Recruiter → not listed; by id → 404.
- (negative) Admin added a role outside my allowed pairs to my pending invitee → the row has no actions; resend/revoke → refused.
- (negative) Admin revoked my invitation → no «Запросити знову» (G2).
- (negative) Forged request to change email, roles, name or activation of my invitee → 404.
- (negative) After the right ends → the section and all requests give 404.

**Events:** `user.invite_resent`, `user.invite_revoked`, `user.reinvited`, actor = inviter. **Notifications:** invitation email on resend and again; nothing on revoke.
**Edge cases:** resend or revoke against acceptance → first saved wins, the other gets «Запрошення вже прийнято» or «Запрошення недійсне»; Admin and inviter act at once → the second sees the refreshed state.

### STORY-ROLE-05-12: Admin sees who invited whom

As an **Admin**, I want to see the inviter of every person, so that I control delegated access.

**Acceptance criteria**

- Given a user card, Then the invitation block shows «Хто запросив: {name}» (kept after the inviter loses the right or is deactivated).
- Given «Журнал дій», Then every grant, removal, invitation, resend, revocation and refused attempt is there with actor and time.
- (negative) Heads and all other non-Admins cannot open user cards or the audit log → 404.

### STORY-ROLE-05-13: Invitee accepts a delegated invitation

As a **new Recruiter or HR**, I want the same acceptance as today (email link or Google), so that I get in.

**Acceptance criteria**

- Given a delegated invitation, Then STORY-ROLE-05-2 applies unchanged.
- Given the inviter lost the right before I accepted, Then I see «Запрошення недійсне» (G1).
- (negative) Another Google email, expired, used or revoked link → refused, as today.

## 3. Sign-in

No change: email link and Google both stay.

## 4. Ukrainian texts

| Place                          | Text                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Switch on user card            | «Може запрошувати»                                                                                                                    |
| Switch hint                    | «Зможе запрошувати: {pairs}. Інші ролі запрошує лише адміністратор.»                                                                  |
| Switch-off confirmation        | «Вимкнути право запрошувати: {name}?» · «Неприйнятих запрошень буде відкликано: {count}.» · [Вимкнути] [Скасувати]                    |
| Menu and page title            | «Запрошення» · «Мої запрошення»                                                                                                       |
| Empty list                     | «Запрошень ще немає» · «Запросіть людину до своєї вертикалі.»                                                                         |
| Dialog                         | «Запросити до команди»; fields and «Надіслати запрошення» as in the Admin dialog                                                      |
| Extra status                   | «Прийнято»                                                                                                                            |
| E-DUP                          | «На цю адресу не можна надіслати запрошення. Зверніться до адміністратора.»                                                           |
| E-OWN                          | «Ви вже запрошували цю адресу.» + «Показати в списку»                                                                                 |
| E-LIMIT                        | «Ліміт запрошень вичерпано. Спробуйте пізніше або зверніться до адміністратора.»                                                      |
| Row without actions            | «Керує адміністратор»                                                                                                                 |
| User card (Admin)              | «Хто запросив: {name}»                                                                                                                |
| Email intro (delegated only)   | «{inviterName} запрошує вас до системи рекрутингу Hiring.» (Admin letter keeps «Адміністратор запросив вас…»)                         |
| Invalid / incomplete link page | replace «Попросіть адміністратора…» / «попросіть адміністратора…» with «Попросіть того, хто вас запросив, надіслати нове запрошення.» |
| Audit labels                   | «Надано право запрошувати» · «Знято право запрошувати» · «Відмовлено в запрошенні»                                                    |

Reused: resend, revoke, «Запросити знову», their dialogs and toasts, «Сторінку не знайдено або доступ обмежено.».

## 5. Decided answers (owner, 2026-12-24: the recommendation in every row)

| #   | Question                                                      | Options                                                                  | Recommendation                                                                        |
| --- | ------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| G1  | The right is removed while invitations are not accepted       | a) revoke them automatically; b) they stay valid                         | a) — nobody joins on the word of a person who no longer may invite                    |
| G2  | May the inviter «Запросити знову» after a revocation          | a) only if they revoked it; b) never, Admin only                         | a) — an Admin's revocation stays final                                                |
| G3  | The duplicate message shows that an address is already taken  | a) one neutral message and 20 sends per 24 h; b) always «sent», no email | a) — b) misleads the inviter                                                          |
| G4  | 2FA for inviters (today mandatory only for Admin and Finance) | a) not required; b) required to invite                                   | a) — they create only the lowest role in their own vertical; security review confirms |
| G5  | Existing person needs one more vertical or role               | a) Admin only; b) inviter adds it                                        | a) — it changes a live account                                                        |

## 6. Traceability

| PRD ID                    | Stories       | Tests      |
| ------------------------- | ------------- | ---------- |
| ROLE-05, D210             | ROLE-05-9..13 | pending QA |
| VIS-01..03 (inviter list) | ROLE-05-11    | pending QA |

## 7. Status

- **Ready for build:** ROLE-05-9..13.
- **Blocked by questions:** none.
