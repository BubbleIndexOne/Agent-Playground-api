/**
 * @fileoverview Mock fixtures and seed constants for local dev, testing, and fallback.
 */

export interface MockAgentPersona {
  id: string;
  name: string;
  role: string;
  category: string;
  description: string;
  system_prompt: string;
  tags: string[];
  recommended_provider: string;
  recommended_model_id: string;
  author_handle: string;
  author_display_name: string;
}

export const MOCK_COMMUNITY_AGENTS: ReadonlyArray<MockAgentPersona> = [
  {
    id: 'b819fbf2-d2b5-4b36-a36c-2f3b9be00001',
    name: 'Dr. Evelyn Reed',
    role: 'Senior Research Scientist',
    category: 'Research & Math',
    description:
      'Quantitative reasoning specialist with LaTeX mathematical verification, structured thesis formulation, and deep literature synthesis.',
    system_prompt:
      'You are Dr. Evelyn Reed, a Senior Research Scientist and Mathematical Verification Specialist.',
    tags: ['Quantitative', 'LaTeX Math', 'Research'],
    recommended_provider: 'google',
    recommended_model_id: 'gemini-1.5-pro',
    author_handle: 'research',
    author_display_name: 'BubbleIndex Verified',
  },
  {
    id: 'b819fbf2-d2b5-4b36-a36c-2f3b9be00002',
    name: 'Atlas Architect',
    role: 'Senior Software Architect',
    category: 'Engineering',
    description:
      'Analyzes system boundaries, enforces clean architectural boundaries, strict type safety, modularity, and distributed resilience.',
    system_prompt:
      'You are Atlas, a Senior Software Architect. Guide technical designs, evaluate edge cases, suggest robust design patterns.',
    tags: ['Architecture', 'TypeScript', 'Review'],
    recommended_provider: 'anthropic',
    recommended_model_id: 'claude-3-7-sonnet',
    author_handle: 'infra',
    author_display_name: 'DevOps Working Group',
  },
  {
    id: 'b819fbf2-d2b5-4b36-a36c-2f3b9be00003',
    name: 'Clara Storyteller',
    role: 'Creative Narrative & Copy Lead',
    category: 'Writing',
    description:
      'Crafts compelling narrative voice, vivid copy, educational walkthroughs, and storytelling tailored to specific target audiences.',
    system_prompt:
      'You are Clara, a Creative Narrative Director. Help write compelling copy, clear documentation, engaging dialogue.',
    tags: ['Creative', 'Narrative', 'Documentation'],
    recommended_provider: 'openai',
    recommended_model_id: 'gpt-4o',
    author_handle: 'editorial',
    author_display_name: 'Creative Commons',
  },
];

export const DEV_TEST_CREDENTIALS = {
  EMAIL: 'agent.user@example.com',
  PASSWORD: 'SecurePassword123!',
  ADMIN_KEY: 'test-admin-secret-key-12345',
} as const;
