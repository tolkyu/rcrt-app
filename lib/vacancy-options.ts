export {
  VACANCY_LOCATION_MAX,
  VACANCY_PROBATION_DEFAULT,
  VACANCY_PROBATION_MAX,
  VACANCY_PROBATION_MIN,
} from './vacancy-limits';
export const VACANCY_SENIORITIES = [
  'Джуніор',
  'Мідл',
  'Сеніор',
  'Лід',
] as const;
export const VACANCY_EMPLOYMENT_TYPES = [
  'Повна зайнятість',
  'Часткова зайнятість',
  'Проєктна зайнятість',
] as const;
export const VACANCY_WORK_FORMATS = ['REMOTE', 'OFFICE', 'HYBRID'] as const;
export const VACANCY_SALARY_CURRENCIES = ['USD', 'EUR', 'UAH'] as const;
