import { Injectable } from '@nestjs/common';
import type { AppPlatform, Prefs } from '@mqr/shared';
import { and, eq, gt, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { type Db, InjectDb } from '../../core/db/db.module.js';
import { type AgentRow, agents } from '../agents/agents.schema.js';

type NewAgentRow = typeof agents.$inferInsert;
import { areas } from '../areas/areas.schema.js';
import { chatThreads } from '../chat/chat.schema.js';
import { favorites } from '../favorites/favorites.schema.js';
import { notifications, pushTokens } from '../notifications/notifications.schema.js';
import { priceAlerts } from '../prices/prices.schema.js';
import { viewings } from '../viewings/viewings.schema.js';
import { clientPrefs, type NewUserRow, type UserRow, users } from './users.schema.js';

/** All database access for accounts. Deleted accounts are never returned. */
@Injectable()
export class UsersRepository {
  constructor(@InjectDb() private readonly db: Db) {}

  /** The account's app build, platform and now, for the app versions report; `updated_at` stays as it was. */
  async recordApp(id: number, build: number, platform: AppPlatform): Promise<void> {
    await this.db.update(users).set({ appBuild: build, appPlatform: platform, appSeenAt: new Date(), updatedAt: sql`${users.updatedAt}` }).where(eq(users.id, id));
  }

  /** Not deleted, not suspended (phase 22), and not an agent an admin has turned off (phase 18): they lose access at once. */
  private async findActive(where: SQL): Promise<UserRow | undefined> {
    const [row] = await this.db
      .select({ user: users })
      .from(users)
      .leftJoin(agents, eq(agents.userId, users.id))
      .where(and(where, isNull(users.deletedAt), isNull(users.suspendedAt), or(ne(users.role, 'agent'), eq(agents.active, true))));
    return row?.user;
  }

  findActiveById(id: number): Promise<UserRow | undefined> {
    return this.findActive(eq(users.id, id));
  }

  /** Whether any account holds this address, including suspended and turned-off ones (deleted ones release it). */
  async emailInUse(email: string): Promise<boolean> {
    const [row] = await this.db.select({ id: users.id }).from(users).where(eq(users.email, email));
    return row !== undefined;
  }

  findActiveByEmail(email: string): Promise<UserRow | undefined> {
    return this.findActive(eq(users.email, email));
  }

  async findAgentProfile(userId: number): Promise<AgentRow | undefined> {
    const [row] = await this.db.select().from(agents).where(eq(agents.userId, userId));
    return row;
  }

  /**
   * A staff member's self-edit reaches their public advisor profile too: the phone always, and a
   * name the advisor copies still mirror (a custom name an admin set is left alone).
   */
  async syncAgentProfile(userId: number, changes: { name?: string; phone?: string | null }, prevName: string): Promise<void> {
    const profile = await this.findAgentProfile(userId);
    if (!profile) return;
    const set: Partial<NewAgentRow> = {};
    if (changes.phone !== undefined) set.phone = changes.phone === null ? undefined : changes.phone;
    if (changes.name && profile.nameAr === prevName && profile.nameEn === prevName) set.nameAr = set.nameEn = changes.name;
    if (Object.keys(set).length) await this.db.update(agents).set(set).where(eq(agents.userId, userId));
  }

  async create(data: NewUserRow): Promise<number> {
    const [{ id }] = await this.db.insert(users).values(data).$returningId();
    return id;
  }

  async update(id: number, data: Partial<NewUserRow>): Promise<void> {
    await this.db
      .update(users)
      .set(data)
      .where(and(eq(users.id, id), isNull(users.deletedAt)));
  }

  /**
   * Deletes an account (contract §15 privacy): personal data is wiped and the email is
   * released so it can sign up again. The row stays so past records keep their links.
   * Returns the ids of the conversations deleted, so their photos can go too.
   */
  async softDelete(id: number): Promise<number[]> {
    return this.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ name: '', email: null, phone: null, passwordHash: null, deletedAt: new Date() })
        .where(and(eq(users.id, id), isNull(users.deletedAt)));
      // Preferences, saved homes, price alerts and notifications are personal too, and the phones get no more pushes.
      await tx.delete(clientPrefs).where(eq(clientPrefs.userId, id));
      await tx.delete(favorites).where(eq(favorites.userId, id));
      await tx.delete(priceAlerts).where(eq(priceAlerts.userId, id));
      // Their coming viewings are cancelled, so the agents' hours are free again; past ones stay as they were.
      await tx.update(viewings).set({ status: 'cancelled' }).where(and(eq(viewings.clientId, id), isNotNull(viewings.active), gt(viewings.startsAt, new Date())));
      // Their conversations are personal too (the messages go with them).
      const threads = await tx.select({ id: chatThreads.id }).from(chatThreads).where(eq(chatThreads.clientId, id));
      await tx.delete(chatThreads).where(eq(chatThreads.clientId, id));
      await tx.delete(notifications).where(eq(notifications.userId, id));
      await tx.delete(pushTokens).where(eq(pushTokens.userId, id));
      return threads.map((t) => t.id);
    });
  }

  /** A client's saved preferences, or undefined before onboarding. */
  async findPrefs(userId: number): Promise<Prefs | undefined> {
    const [row] = await this.db.select().from(clientPrefs).where(eq(clientPrefs.userId, userId));
    return (
      row && {
        purpose: row.purposes,
        budgetMax: row.budgetMax,
        areas: row.areaIds,
        types: row.types,
        beds: row.minBeds,
        interests: row.interests,
      }
    );
  }

  /** Every active client who has been through onboarding, with their saved preferences. */
  async clientsWithPrefs(): Promise<{ userId: number; prefs: Prefs }[]> {
    const rows = await this.db
      .select({ userId: clientPrefs.userId, prefs: clientPrefs })
      .from(clientPrefs)
      .innerJoin(users, eq(users.id, clientPrefs.userId))
      .where(and(eq(users.role, 'client'), isNull(users.deletedAt)));
    return rows.map((r) => ({
      userId: r.userId,
      prefs: {
        purpose: r.prefs.purposes,
        budgetMax: r.prefs.budgetMax,
        areas: r.prefs.areaIds,
        types: r.prefs.types,
        beds: r.prefs.minBeds,
        interests: r.prefs.interests,
      },
    }));
  }

  /** Saves a client's preferences, replacing any saved before. */
  async savePrefs(userId: number, p: Prefs): Promise<void> {
    const row = { purposes: p.purpose, budgetMax: p.budgetMax, areaIds: p.areas, types: p.types, minBeds: p.beds, interests: p.interests };
    await this.db
      .insert(clientPrefs)
      .values({ userId, ...row })
      .onDuplicateKeyUpdate({ set: row });
  }

  /** How many of these area ids exist. */
  async countAreas(ids: string[]): Promise<number> {
    if (!ids.length) return 0;
    return this.db.$count(areas, inArray(areas.id, ids));
  }
}
