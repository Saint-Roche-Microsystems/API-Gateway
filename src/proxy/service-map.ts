// Prefijo de ruta pública -> variable de entorno con la URL base del servicio dueño.
// Mismos 7 prefijos que hoy expone el monolito (ver index.html, sección 3).
// statistics/ranking/ranks/achievements son todos dominio de progression-service
// (index.html, sección 1: "progression-service ... Statistics + Ranks + Achievements + Ranking").
export const SERVICE_MAP: Record<string, string> = {
  auth: 'AUTH_SERVICE_URL',
  users: 'USERS_SERVICE_URL',
  bets: 'BETS_SERVICE_URL',
  statistics: 'PROGRESSION_SERVICE_URL',
  ranking: 'PROGRESSION_SERVICE_URL',
  ranks: 'PROGRESSION_SERVICE_URL',
  achievements: 'PROGRESSION_SERVICE_URL',
};
