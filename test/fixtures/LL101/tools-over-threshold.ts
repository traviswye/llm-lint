import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

await client.messages.create({
  model: 'claude-sonnet-4-6',
  max_tokens: 1024,
  tools: [
    {
      name: 'search_jobs',
      description: 'Search the structured job-posting database. Accepts a query string, a location filter, a seniority filter, and optional salary range bounds. Returns up to 20 matching jobs with their full posting text, company metadata, posting URL, and extracted skill tags. Use this tool when the user asks about job openings, market conditions in a specific function, or wants concrete listings. Do not use this tool for general career advice — use the advise_career tool for that instead. The query string supports boolean operators (AND, OR, NOT) and field qualifiers (title:, company:, location:, skill:). Results are ranked by posting recency and relevance score, with a small boost for verified-employer postings.',
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Boolean/qualified query string as described above.' },
          location: { type: 'string', description: 'Location filter: city, state, country, or "remote".' },
          seniority: { type: 'string', enum: ['intern', 'junior', 'mid', 'senior', 'staff', 'principal'] },
          salary_min: { type: 'number', description: 'Minimum annual base salary in USD.' },
          salary_max: { type: 'number', description: 'Maximum annual base salary in USD.' },
        },
        required: ['query'],
      },
    },
    {
      name: 'advise_career',
      description: 'Provide structured career advice given a candidate profile and a stated goal. Returns a list of concrete next-step recommendations grouped by time horizon (immediate, 3-month, 12-month). Use this tool for strategic questions like "how do I transition from backend to ML engineering" or "what should I focus on to reach staff level". Do not use this tool for listings or market data — use search_jobs for that instead. The recommendations are calibrated to the candidate profile you provide: if the profile is thin, recommendations will lean toward skill-building and portfolio projects; if the profile is strong, they will lean toward positioning and role targeting.',
      input_schema: {
        type: 'object',
        properties: {
          profile_summary: { type: 'string', description: 'One-paragraph summary of the candidate background.' },
          goal: { type: 'string', description: 'Career goal the candidate is trying to reach.' },
          horizon_months: { type: 'number', description: 'Time horizon in months for the advice.' },
        },
        required: ['profile_summary', 'goal'],
      },
    },
    {
      name: 'score_resume_against_posting',
      description: 'Given a resume blob and a job posting blob, produce a calibrated 0-10 match score and a structured gap analysis. Use this tool when the user has both a specific posting and a specific resume in hand and wants a numeric assessment rather than qualitative advice. The score is produced by the same rubric used by the downstream PDF generator, so two calls on the same pair will produce the same score — determinism matters because the score is the threshold gate for whether a tailored cover letter is generated. Gap analysis returns three buckets: required_skills_present, required_skills_missing, and transferable_credit, each an array of strings. The transferable_credit bucket represents required skills for which the candidate has demonstrable adjacent experience but not the literal checkmark. Use this tool only for scoring; use advise_career for strategy and search_jobs for listings.',
      input_schema: {
        type: 'object',
        properties: {
          resume_text: { type: 'string', description: 'Full resume as plain text. Markdown allowed, HTML stripped.' },
          posting_text: { type: 'string', description: 'Full job posting as plain text. Include company metadata if available.' },
          rubric_version: { type: 'string', description: 'Rubric version to apply. Default "v2". Use "v1" only for backwards-compatible comparisons.' },
        },
        required: ['resume_text', 'posting_text'],
      },
    },
  ],
  messages: [{ role: 'user', content: 'hi' }],
});
