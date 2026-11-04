import { ValueTransformer } from 'typeorm';

/** Postgres devuelve `time` como 'HH:mm:ss'; la API trabaja con 'HH:mm'. */
export const TIME_HHMM: ValueTransformer = {
  to: (value?: string | null) => value ?? null,
  from: (value?: string | null) => (value ? String(value).slice(0, 5) : null),
};
