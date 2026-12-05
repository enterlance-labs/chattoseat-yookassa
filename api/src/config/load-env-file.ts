import { config } from 'dotenv';

// В production переменные приходят из окружения контейнера, файл не читается.
// Локально порядок от частного к общему; уже заданные переменные сильнее файлов.
if (process.env.NODE_ENV !== 'production') {
  config({
    path: ['.env.development.local', '.env.development', '.env'],
    quiet: true,
  });
}
