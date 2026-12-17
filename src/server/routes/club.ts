// باشگاه مشتریان: members, points, rules, the SMS panel and texts to members. The register looks up
// and joins members with pos.sell; the club's screens need club.read, and changes club.manage.

import { Hono } from 'hono';
import { CLUB_SEGMENTS, type ClubSegment } from '#contracts/loyalty.ts';
import { can } from '#platform/actor.ts';
import { forbidden } from '#platform/errors.ts';
import type { System } from '#system/index.ts';
import { actor, body, type Ctx, type Env, idParam, params, perm } from '../http.ts';

/** The register and the club's screens both look members up. */
const lookup = (c: Ctx) => {
  const a = actor(c);
  if (!can(a, 'pos.sell') && !can(a, 'club.read')) throw forbidden();
};

export function clubRoutes({ loyalty }: System) {
  return new Hono<Env>()
    .get('/club/card/:id', async (c) => {
      lookup(c);
      return c.json(await loyalty.card(idParam(c)));
    })
    .get('/club/find', async (c) => {
      lookup(c);
      return c.json(await loyalty.findByMobile(c.req.query('mobile') ?? ''));
    })
    .post('/club/join', async (c) => c.json(await loyalty.join(actor(c), await body(c))))
    .get('/club/summary', perm('club.read'), async (c) => c.json(await loyalty.summary(actor(c))))
    .get('/club/members', perm('club.read'), async (c) =>
      c.json(await loyalty.listMembers(actor(c), params(c))),
    )
    .get('/club/members/:id', perm('club.read'), async (c) =>
      c.json(await loyalty.getMember(actor(c), idParam(c))),
    )
    .put('/club/members/:id', perm('club.manage'), async (c) => {
      await loyalty.updateMember(actor(c), idParam(c), await body(c));
      return c.json({ ok: true });
    })
    .post('/club/members/:id/adjust', perm('club.manage'), async (c) => {
      await loyalty.adjust(actor(c), idParam(c), await body(c));
      return c.json({ ok: true });
    })
    .put('/club/rules', perm('club.manage'), async (c) =>
      c.json(await loyalty.saveRules(actor(c), await body(c))),
    )
    .get('/club/sms', perm('club.manage'), async (c) => c.json(await loyalty.smsPanel(actor(c))))
    .put('/club/sms', perm('club.manage'), async (c) =>
      c.json(await loyalty.setSmsPanel(actor(c), await body(c))),
    )
    .get('/club/audience', perm('club.read'), async (c) => {
      const segment = c.req.query('segment') ?? 'all';
      return c.json({
        count: await loyalty.audience(actor(c), (segment in CLUB_SEGMENTS ? segment : 'all') as ClubSegment),
      });
    })
    .get('/club/campaigns', perm('club.read'), async (c) =>
      c.json(await loyalty.campaigns(actor(c), params(c))),
    )
    .post('/club/campaigns', perm('club.manage'), async (c) =>
      c.json(await loyalty.sendCampaign(actor(c), await body(c))),
    );
}
