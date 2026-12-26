import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import {
  removeThrowawayPlaces,
  removeThrowawayPositions,
} from '../postman/cleanup';

export const removeE2EPositions = (namePrefix: string) =>
  removeThrowawayPositions(
    {
      ...(existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {}),
      ...process.env,
    },
    namePrefix,
  );

export const removeE2EPlaces = (namePrefix: string) =>
  removeThrowawayPlaces(
    {
      ...(existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {}),
      ...process.env,
    },
    namePrefix,
  );
