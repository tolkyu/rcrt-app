ALTER TABLE "app"."rejection_reason" ADD COLUMN "offered_in_form" boolean DEFAULT true NOT NULL;--> statement-breakpoint
INSERT INTO app.rejection_reason (code, label_uk, requires_comment, is_system, offered_in_form, sort_order) VALUES
  ('VACANCY_DELETED', 'Вакансію видалено', false, true, false, 9);
