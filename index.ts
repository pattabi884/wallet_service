// index.ts
import express from 'express';
import type { Request, Response } from 'express'; 
import bodyParser from 'body-parser';
import { Prisma } from '@prisma/client';

// IMPORT THE CONNECTION WE MADE
import { prisma } from './db.ts'; 

const app = express();
app.use(bodyParser.json());

// --- TYPES ---
interface SetupWalletReq { userId: string; initialBalance: number; }
interface DebitReq { userId: string; amount: number; referenceId: string; }
interface UpdateReq { transactionId: string; status: 'SUCCESS' | 'FAILED'; }

// --- API: SETUP WALLET ---
app.post('/api/setup-wallet', async (req: Request<{}, {}, SetupWalletReq>, res: Response) => {
  try {
    const { userId, initialBalance } = req.body;
    const wallet = await prisma.wallet.create({
      data: {
        userId,
        availableBalance: new Prisma.Decimal(initialBalance),
        lockedBalance: new Prisma.Decimal(0)
      }
    });
    res.json(wallet);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// --- API: DEBIT (LOCK FUNDS) ---
app.post('/api/debit', async (req: Request<{}, {}, DebitReq>, res: Response) => {
  try {
    const { userId, amount, referenceId } = req.body;
    const decimalAmount = new Prisma.Decimal(amount);

    const result = await prisma.$transaction(async (tx) => {
      const wallet = await tx.wallet.findUnique({ where: { userId } });
      if (!wallet) throw new Error("Wallet not found");

      if (wallet.availableBalance.lessThan(decimalAmount)) {
        throw new Error("Insufficient available balance");
      }

      const transaction = await tx.transaction.create({
        data: {
          walletId: wallet.id,
          amount: decimalAmount,
          type: 'DEBIT',
          status: 'PENDING',
          referenceId
        }
      });

      await tx.wallet.update({
        where: { id: wallet.id },
        data: {
          availableBalance: { decrement: decimalAmount },
          lockedBalance: { increment: decimalAmount }
        }
      });

      return transaction;
    });
    res.json({ success: true, transactionId: result.id, status: 'PENDING' });
  } catch (error: any) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// --- API: UPDATE (FINALIZE) ---
app.post('/api/update', async (req: Request<{}, {}, UpdateReq>, res: Response) => {
  try {
    const { transactionId, status } = req.body;
    const result = await prisma.$transaction(async (tx) => {
      const transaction = await tx.transaction.findUnique({
        where: { id: transactionId },
        include: { wallet: true }
      });

      if (!transaction || transaction.status !== 'PENDING') {
        throw new Error("Invalid transaction");
      }

      let updatedWallet;

      if (status === 'SUCCESS') {
        updatedWallet = await tx.wallet.update({
          where: { id: transaction.walletId },
          data: { lockedBalance: { decrement: transaction.amount } }
        });
        await tx.transaction.update({
          where: { id: transactionId },
          data: { status: 'SUCCESS' }
        });
        await tx.ledger.create({
          data: {
            walletId: transaction.walletId,
            transactionId: transaction.id,
            amount: transaction.amount.negated(),
            balanceAfter: updatedWallet.availableBalance
          }
        });
      } else {
        updatedWallet = await tx.wallet.update({
          where: { id: transaction.walletId },
          data: {
            lockedBalance: { decrement: transaction.amount },
            availableBalance: { increment: transaction.amount }
          }
        });
        await tx.transaction.update({
          where: { id: transactionId },
          data: { status: 'FAILED' }
        });
      }
      return { transactionId, status };
    });
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, error: error.message });
  }
});

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Successfully connected to the server`);
});