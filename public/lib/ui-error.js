import { ApiError } from './api.js';

export const UNKNOWN_MESSAGE = 'Что-то пошло не так. Попробуйте ещё раз.';

export function toUiError(error) {
  if (error instanceof ApiError) return { code: error.code, message: error.message, details: error.details };
  console.error(error);
  return { code: 'unknown', message: UNKNOWN_MESSAGE };
}

export const isUnauthorized = (error) => error instanceof ApiError && error.code === 'unauthorized';
