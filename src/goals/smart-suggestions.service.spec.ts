import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appConfig } from '../config.js';
import {
  blockNoteText,
  SmartSuggestionsService,
} from './smart-suggestions.service.js';

describe('SMART AI adapter', () => {
  const prisma = {
    project: { findUnique: vi.fn() },
    description: { findUnique: vi.fn() },
    goal: { findMany: vi.fn() },
  };
  const fetchMock = vi.fn();
  const warnMock = vi.fn();
  const originalUrl = appConfig.aiServiceUrl;
  const originalAiServiceToken = appConfig.aiServiceToken;
  const originalTimeout = appConfig.aiRequestTimeoutMs;
  const generated = {
    specific: {
      proposedNames: ['Read ten books', 'Study literature', 'Review classics'],
    },
    resonable: {
      status: 'newGoal',
      proposedReasons: ['Knowledge', 'Practice', 'Progress'],
    },
  };
  const service = new SmartSuggestionsService(prisma as never);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(warnMock);
    vi.stubGlobal('fetch', fetchMock);
    appConfig.aiServiceUrl = 'http://ai:8000/';
    appConfig.aiServiceToken = 'test-ai-service-token-at-least-32-bytes';
    appConfig.aiRequestTimeoutMs = 1000;
    prisma.project.findUnique.mockResolvedValue({
      id: 'project-1',
      projectName: 'Books',
      description: 'description-id',
    });
    prisma.description.findUnique.mockResolvedValue({
      body: [
        {
          type: 'paragraph',
          id: 'private-block-id',
          content: [
            { type: 'text', text: 'Learn ', styles: { bold: true } },
            {
              type: 'link',
              href: 'https://example.org',
              content: [{ type: 'text', text: 'literature' }],
            },
          ],
          children: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'Classics' }],
            },
          ],
        },
      ],
    });
    prisma.goal.findMany.mockResolvedValue([
      { goalName: 'Existing goal', status: 'done' },
    ]);
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        blocks: [{ type: 'paragraph', text: JSON.stringify(generated) }],
      }),
    });
  });

  afterEach(() => {
    appConfig.aiServiceUrl = originalUrl;
    appConfig.aiServiceToken = originalAiServiceToken;
    appConfig.aiRequestTimeoutMs = originalTimeout;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends project, plain BlockNote text and existing goals using the unchanged AI contract', async () => {
    expect(
      await service.generateForNewGoal('project-1', 'new-goal', 'Read'),
    ).toEqual(generated);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('http://ai:8000/v1/answers');
    const request = JSON.parse(options.body);
    expect(request).toMatchObject({
      model: 'gemini-3-8-flash',
      web_search: false,
      include_images: false,
      records: [
        { entity_type: 'project', entity_id: 'project-1', title: 'Books' },
      ],
    });
    expect(JSON.parse(request.records[0].text)).toEqual({
      projectName: 'Books',
      description: 'Learn literature\nClassics',
      existingGoals: [{ goalName: 'Existing goal', status: 'done' }],
    });
    expect(request.question).toContain('Read');
    expect(request.question).toContain('one maximally specific, one concise');
    expect(request.question).toContain('do not invent numerical targets');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(options.headers.Authorization).toBe(
      'Bearer test-ai-service-token-at-least-32-bytes',
    );
    expect(prisma.goal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { currentProjectID: 'project-1', id: { not: 'new-goal' } },
      }),
    );
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it('supports nested columns and table cells without exporting metadata', () => {
    expect(
      blockNoteText([
        {
          type: 'columnList',
          children: [
            {
              type: 'column',
              children: [
                {
                  type: 'table',
                  content: {
                    type: 'tableContent',
                    rows: [
                      {
                        cells: [
                          [{ type: 'text', text: 'A' }],
                          {
                            content: [{ type: 'text', text: 'B' }],
                            props: { color: 'red' },
                          },
                        ],
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
      ]),
    ).toBe('A\tB');
    expect(
      blockNoteText([
        { type: 'paragraph', props: { url: 'secret' }, content: [] },
      ]),
    ).toBe('');
  });

  it('handles missing descriptions and accepts fenced JSON in a paragraph', async () => {
    prisma.description.findUnique.mockResolvedValue(null);
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        blocks: [
          {
            type: 'paragraph',
            text: '```json\n' + JSON.stringify(generated) + '\n```',
          },
        ],
      }),
    });
    expect(
      await service.generateForNewGoal('project-1', 'goal', 'Read'),
    ).toEqual(generated);
    expect(
      JSON.parse(JSON.parse(fetchMock.mock.calls[0][1].body).records[0].text)
        .description,
    ).toBe('');
  });

  it('retries a nested SMART response with the validation error and expected structure', async () => {
    const invalid = {
      specific: { ...generated.specific, resonable: generated.resonable },
    };
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        blocks: [{ type: 'paragraph', text: JSON.stringify(invalid) }],
      }),
    });

    expect(
      await service.generateForNewGoal('project-1', 'goal', 'Read'),
    ).toEqual(generated);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = JSON.parse(fetchMock.mock.calls[0][1].body);
    const retry = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(retry).toMatchObject({
      model: first.model,
      records: first.records,
      web_search: false,
      include_images: false,
    });
    expect(retry.question).toContain('specific.resonable');
    expect(retry.question).toContain('is not allowed');
    expect(retry.question).toContain('"specific":');
    expect(retry.question).toContain('"resonable":');
    expect(retry.question).toContain('Read');
    expect(retry.question).toContain('do not invent numerical targets');
  });

  it('keeps the retry within the question limit without dropping the goal name', async () => {
    await service.generateForNewGoal('project-1', 'goal', 'Read');
    const initialQuestion = JSON.parse(
      fetchMock.mock.calls[0][1].body,
    ).question;
    const goalName = 'a'.repeat(
      4000 - (initialQuestion.length - 'Read'.length),
    );
    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ blocks: [{ type: 'paragraph', text: 'Not JSON' }] }),
    });
    expect(
      await service.generateForNewGoal('project-1', 'goal', goalName),
    ).toEqual(generated);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).question.length).toBe(
      4000,
    );
    const retry = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(retry.question.length).toBeLessThanOrEqual(4000);
    expect(retry.question).toContain(goalName);
    expect(retry.question).toContain('Invalid SMART JSON');
  });

  it.each([
    {},
    { blocks: [{ type: 'paragraph', text: 'Not JSON' }] },
    {
      blocks: [
        {
          type: 'paragraph',
          text: '{"specific":{"proposedNames":["only one"]},"resonable":{"status":"newGoal","proposedReasons":["A","B","C"]}}',
        },
      ],
    },
    {
      blocks: [
        {
          type: 'paragraph',
          text: JSON.stringify({
            ...generated,
            resonable: { ...generated.resonable, status: 'invalid' },
          }),
        },
      ],
    },
    {
      blocks: [
        {
          type: 'paragraph',
          text: JSON.stringify({
            ...generated,
            specific: { proposedNames: ['A', '', 'C'] },
          }),
        },
      ],
    },
    {
      blocks: [
        {
          type: 'paragraph',
          text: JSON.stringify({
            ...generated,
            specific: { proposedNames: ['A', 'A', 'C'] },
          }),
        },
      ],
    },
  ])('rejects malformed or invalid SMART answers %j', async (response) => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => response });
    expect(
      await service.generateForNewGoal('project-1', 'goal', 'Read'),
    ).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(warnMock).toHaveBeenCalled();
  });

  it.each([
    new Error('Network unavailable'),
    new DOMException('Timed out', 'TimeoutError'),
  ])('reports transport failures explicitly', async (error) => {
    fetchMock.mockRejectedValue(error);
    expect(
      await service.generateForNewGoal('project-1', 'goal', 'Read'),
    ).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(warnMock).toHaveBeenCalled();
  });

  it('rejects HTTP errors instead of parsing them as success', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503 });
    expect(
      await service.generateForNewGoal('project-1', 'goal', 'Read'),
    ).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not call AI when project or configuration is missing', async () => {
    expect(await service.generateForNewGoal(null, 'goal', 'Read')).toBeNull();
    prisma.project.findUnique.mockResolvedValue(null);
    expect(
      await service.generateForNewGoal('missing', 'goal', 'Read'),
    ).toBeNull();
    prisma.project.findUnique.mockResolvedValue({ projectName: 'Books' });
    appConfig.aiServiceUrl = '';
    expect(
      await service.generateForNewGoal('project-1', 'goal', 'Read'),
    ).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('splits long context within record limits without dropping project text', async () => {
    const text = 'Description '.repeat(2000);
    prisma.description.findUnique.mockResolvedValue({
      body: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    });
    await service.generateForNewGoal('project-1', 'goal', 'Read');
    const request = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(request.records.length).toBeGreaterThan(1);
    expect(
      request.records.every(
        (record: { text: string }) => record.text.length <= 12000,
      ),
    ).toBe(true);
    expect(
      JSON.parse(
        request.records.map((record: { text: string }) => record.text).join(''),
      ).description,
    ).toBe(text);
  });

  it('reports oversized context rather than sending an invalid request or silently truncating it', async () => {
    prisma.description.findUnique.mockResolvedValue({
      body: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'a'.repeat(480000) }],
        },
      ],
    });
    expect(
      await service.generateForNewGoal('project-1', 'goal', 'Read'),
    ).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warnMock).toHaveBeenCalled();
  });

  it('propagates database context failures', async () => {
    prisma.goal.findMany.mockRejectedValue(new Error('Database unavailable'));
    await expect(
      service.generateForNewGoal('project-1', 'goal', 'Read'),
    ).rejects.toThrow('Database unavailable');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
