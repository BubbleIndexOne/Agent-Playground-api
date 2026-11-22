import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { agentsRouter } from '../../../src/routes/agents';

export function createAgentsApp() {
  const app = new Hono();
  app.route('/agents', agentsRouter);
  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ statusCode: error.status, message: error.message }, error.status);
    }
    return c.json({ statusCode: 500, message: (error as Error).message }, 500);
  });
  return app;
}

export const mockUser = {
  id: 'user-uuid-111',
  sub: 'user-uuid-111',
  email: 'agent.owner@example.com',
};

export const sampleAgentRow = {
  id: 'e4b2d184-722a-4632-a5e2-040212a42167',
  owner_id: 'user-uuid-111',
  name: 'Dr. Elena Vance',
  description: 'Senior Quant Specialist',
  system_prompt: 'You analyze formulas rigorously.',
  source_preset_id: 'c1f72a44-8839-4d6b-9c29-379a0b18e69b',
  model_provider: 'google',
  model_id: 'gemini-2.5-flash',
  model_params: { temperature: 0.2 },
  avatar_json: {
    sides: 0,
    round: 0.88,
    bumps: 0.04,
    point: 0.32,
    pa: -2.3,
    sx: 1.05,
    sy: 0.96,
    rot: 0.12,
    color: '#00a590',
    es: 1.1,
    tilt: 0.15,
    sp: 0.36,
    fx: 0.05,
    fy: -0.15,
  },
  attached_connectors: ['postgres'],
  is_archived: false,
  created_at: '2026-11-15T09:20:00.000Z',
  updated_at: '2026-11-15T09:20:00.000Z',
};

export const sampleToolRow = {
  agent_id: 'e4b2d184-722a-4632-a5e2-040212a42167',
  tool_id: '8a931920-58f1-4db8-bca7-8173426e2f42',
  name: 'math_calculator',
  pinned_version: null,
  current_version: 2,
  status: 'verified',
  type: 'client',
};
