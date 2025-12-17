// db.ts
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import 'dotenv/config';

const connectionString = process.env.DATABASE_URL;

// 1. Create a Connection Pool
// This manages multiple connections for you efficiently
const pool = new Pool({ connectionString });

// 2. Create the Adapter
const adapter = new PrismaPg(pool);

// 3. Initialize Prisma with the Adapter
// This satisfies the "non-empty options" requirement
export const prisma = new PrismaClient({ adapter });