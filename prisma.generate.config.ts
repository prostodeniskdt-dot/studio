import { defineConfig } from 'prisma/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { config } from 'dotenv';

config({ path: ['.env.local', '.env'], quiet: true });

// Prisma 6 reads the datasource even for offline client generation. Without a
// URL it falls back to downloading a native engine before reading engineType.
const connectionString = process.env.DATABASE_URL;
if (!connectionString && process.argv[2] === 'generate') {
  process.env.DATABASE_URL = 'postgresql://generate.invalid/unused';
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  experimental: { adapter: true },
  engine: 'js',
  adapter: async () => {
    if (!connectionString) throw new Error('DATABASE_URL не задан');
    return new PrismaPg({ connectionString });
  },
});
