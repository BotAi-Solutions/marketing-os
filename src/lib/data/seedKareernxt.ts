// B2C demo data for the kareernxt workspace: India EdTech, Reels/Shorts and WhatsApp, Hinglish hooks; relations use real seed ids.
import { day, toSeedRows, type SeedRecord } from '@/lib/data/seed'

// Stable v4-shaped uuids in their own ca7e… range: section number + item number.
const kid = (section: number, item: number) =>
  `ca7e0000-0000-4000-8${String(section).padStart(3, '0')}-${String(item).padStart(12, '0')}`

const C = (i: number) => kid(1, i) // campaigns
const P = (i: number) => kid(2, i) // pillars & personas
const H = (i: number) => kid(3, i) // hooks
const I = (i: number) => kid(4, i) // ideas
const PR = (i: number) => kid(11, i) // prompts
const E = (i: number) => kid(12, i) // experiments
const M = (i: number) => kid(13, i) // metrics log
const R = (i: number) => kid(14, i) // research
const V = (i: number) => kid(16, i) // short videos

const B2C_VIDEO = ['Instagram Reels', 'YouTube Shorts']

function records(): Record<string, SeedRecord[]> {
  return {
    campaigns: [
      { id: C(1), title: 'Beyond JEE: career paths Reels series', status: 'Active', goal: 'Brand awareness', primary_channels: [...B2C_VIDEO, 'WhatsApp'], start_date: day(-21), end_date: day(40), owner: 'Riya Sharma', target_audience: 'Class 11–12 students unsure about JEE/NEET, and their parents', offer_cta: 'Take the free career-fit quiz', budget: 800, target_leads: 400, brief: 'Show that strong careers exist beyond JEE and NEET. One career per video, in Hinglish, with a clear next step into the free quiz.' },
      { id: C(2), title: 'Parent Dossier WhatsApp nurture', status: 'Planning', goal: 'Nurture', primary_channels: ['WhatsApp', 'Email'], start_date: day(10), end_date: day(70), owner: 'Arjun Mehta', target_audience: 'Parents who downloaded a Parent Dossier', offer_cta: 'Book a free guided session', brief: 'A 4-message WhatsApp sequence that turns a dossier download into a guided session.' },
    ],

    pillars: [
      { id: P(1), title: 'Class 11–12 student exploring options', status: 'Active', type: 'Persona', industry: ['EdTech'], description: '16–18, preparing for boards, under pressure to pick JEE or NEET.', pain_points: 'Does not know what else exists; afraid of disappointing parents; overwhelmed by coaching ads.', key_message: 'There are many good paths. Find the one that fits you, for free.' },
      { id: P(2), title: 'Parent planning a child’s career', status: 'Active', type: 'Persona', industry: ['EdTech'], description: '40–50, wants security for the child, trusts data and other parents.', pain_points: 'Worried about “unknown” careers and wasted fees; gets conflicting advice.', key_message: 'Verified facts on fees, colleges and outcomes, in one dossier.' },
      { id: P(3), title: 'Careers beyond JEE & NEET', status: 'Active', type: 'Content pillar', industry: ['EdTech'], description: 'Design, law, data, aviation, psychology and more: what they are, how to get in, what they pay.', key_message: 'JEE is one door, not the only one.' },
    ],

    hooks: [
      { id: H(1), title: 'JEE nahi nikla? Yeh 7 careers bhi utne hi solid hain.', status: 'Proven', hook_type: 'Contrarian', funnel_stage: 'Awareness', channel_fit: [...B2C_VIDEO], language: 'Hinglish', times_used: 4, times_won: 2, pillars: [P(1), P(3)], example_post: 'JEE nahi nikla? Koi baat nahi.\nYeh 7 careers bhi utne hi solid hain…' },
      { id: H(2), title: 'Papa ne bola engineering karo. Maine yeh choose kiya…', status: 'Testing', hook_type: 'Story', funnel_stage: 'Awareness', channel_fit: [...B2C_VIDEO], language: 'Hinglish', times_used: 2, times_won: 0, pillars: [P(1)] },
      { id: H(3), title: '156 programs, one confused student: shortlist in 10 minutes', status: 'Idea', hook_type: 'How-to', funnel_stage: 'Consideration', channel_fit: ['YouTube Shorts', 'Reddit'], language: 'English', times_used: 0, times_won: 0, pillars: [P(1)] },
      { id: H(4), title: 'Parents, yeh 3 sawaal har counsellor se poochiye', status: 'Testing', hook_type: 'Question', funnel_stage: 'Consideration', channel_fit: ['Instagram Reels', 'WhatsApp'], language: 'Hinglish', times_used: 1, times_won: 0, pillars: [P(2)] },
    ],

    ideas: [
      { id: I(1), title: '“Career of the week” Reels series', status: 'Exploring', idea_type: 'Content series', priority: 'High', impact: 'High', effort: 'M', source: 'Team brainstorm', owner: 'Riya Sharma', one_line: 'Every Monday, one career in 30 seconds: what it is, entrance exam, fees, salary.', why_it_could_work: 'The contrarian career list was our best Reel; a series makes it a habit.', campaign_id: C(1), hook_id: H(1), icps: [P(1)] },
      { id: I(2), title: 'Parent Dossier preview on WhatsApp', status: 'Inbox', idea_type: 'Offer / package', priority: 'Medium', impact: 'High', effort: 'S', source: 'Event / conversation', owner: 'Arjun Mehta', one_line: 'Send page 1 of the dossier on WhatsApp, full dossier after a 2-question form.', icps: [P(2)] },
    ],

    'short-videos': [
      { id: V(1), title: 'Beyond JEE: 7 careers in 30 seconds', status: 'Measuring', platforms: [...B2C_VIDEO], format: 'Text on screen', language: 'Hinglish', variant: 'A', duration_seconds: 28, publish_date: day(-12), creator: 'KareerNXT · Riya', video_url: 'https://www.instagram.com/reel/example-beyond-jee', ai_assisted: true, hook_first_seconds: 'JEE nahi nikla? Yeh 7 careers bhi utne hi solid hain.', script: 'JEE nahi nikla? Koi baat nahi.\n1. Design (NID, NIFT)\n2. Law (CLAT)\n3. Data science\n4. Psychology\n5. Aviation\n6. Hotel management\n7. Architecture (NATA)\nKaunsa fit hai? Free quiz link bio mein.', caption: 'JEE ek darwaza hai, akela nahi. Save karo, dost ko bhejo. #careers #JEE #class12', cta: 'Free career quiz: link in bio', views: 48200, likes: 3100, comments: 240, shares: 890, saves: 1650, follows: 410, sign_ups: 126, campaign_id: C(1), experiment_id: E(1), hook_id: H(1), pillars: [P(3)] },
      { id: V(2), title: 'Papa ne bola engineering karo', status: 'Published', platforms: ['Instagram Reels'], format: 'Skit', language: 'Hinglish', variant: 'B', duration_seconds: 34, publish_date: day(-12), creator: 'KareerNXT · Riya', hook_first_seconds: 'Papa ne bola engineering karo. Maine yeh choose kiya…', script: 'Papa: Engineering karo, safe hai.\nMain: Papa, mujhe design pasand hai.\nPapa: Usme future hai?\nMain: NID se nikle designers ki average salary dekho…\nApne options jaano: free quiz, link bio mein.', caption: 'Har ghar ki kahani? Comment karo apna dream career.', cta: 'Comment your dream career', views: 31500, likes: 1900, comments: 310, shares: 260, saves: 540, follows: 180, sign_ups: 54, campaign_id: C(1), experiment_id: E(1), hook_id: H(2), pillars: [P(1)] },
      { id: V(3), title: 'How to shortlist from 156 programs', status: 'Drafting', platforms: ['YouTube Shorts'], format: 'Screen recording', language: 'English', duration_seconds: 45, creator: 'KareerNXT', hook_first_seconds: '156 programs, one confused student. Here is how to shortlist in 10 minutes.', script: 'Open KareerNXT and take the 2-minute fit quiz.\nFilter by stream, budget and city.\nCompare three programs side by side: fees, entrance exam, outcomes.\nSave your shortlist and share it with your parents.', campaign_id: C(1), hook_id: H(3), pillars: [P(1)] },
      { id: V(4), title: '3 questions parents must ask a counsellor', status: 'Brief', platforms: ['Instagram Reels'], format: 'Talking head', language: 'Hinglish', hook_first_seconds: 'Parents, yeh 3 sawaal har counsellor se poochiye', hook_id: H(4), pillars: [P(2)] },
    ],

    experiments: [
      { id: E(1), title: 'Reels hook: career list vs parent story', status: 'Concluded', channel: 'Instagram Reels', variable_tested: 'Hook', primary_metric: 'Engagement rate', start_date: day(-12), end_date: day(-2), hypothesis: 'A contrarian career list will out-engage a family-story skit with Class 11–12 students.', learning: 'The list won on saves and sign-ups; the skit drew more comments. Keep lists for reach, skits for community.', winner: 'Variant A (career list)', lift_pct: 41, campaign_id: C(1), hooks: [H(1), H(2)] },
    ],

    metrics: [
      { id: M(1), title: `Instagram Reels: ${day(-12)}`, channel: 'Instagram Reels', source: 'Instagram Insights', period_start: day(-12), period_end: day(-6), impressions: 61200, clicks: 1450, leads: 98, spend: 0, campaign_id: C(1), experiment_id: E(1), short_video_id: V(1) },
      { id: M(2), title: `YouTube Shorts: ${day(-12)}`, channel: 'YouTube Shorts', source: 'YouTube Studio', period_start: day(-12), period_end: day(-6), impressions: 22400, clicks: 410, leads: 28, spend: 0, campaign_id: C(1), short_video_id: V(1), notes: 'Same video cross-posted; Shorts audience skews younger.' },
      { id: M(3), title: `Instagram Reels: ${day(-11)}`, channel: 'Instagram Reels', source: 'Instagram Insights', period_start: day(-11), period_end: day(-5), impressions: 39800, clicks: 520, leads: 54, spend: 0, campaign_id: C(1), experiment_id: E(1), short_video_id: V(2) },
    ],

    prompts: [
      { id: PR(1), title: 'Hinglish Reel script from one career', status: 'Approved', use_case: 'Video generation', tool_model: 'Claude', version: 2, quality_rating: 4, owner: 'Riya Sharma', prompt: 'Write a 25-second Hinglish Reel script about {{career}} for Class 11–12 students.\n- First line: a hook under 10 words that challenges “JEE is the only way”\n- One line each: what the job is, entrance exam, typical fees, typical starting salary\n- End: “Free quiz, link bio mein”\nKeep facts verifiable; no guarantees.', inputs_needed: 'Career, verified fee and salary ranges' },
    ],

    research: [
      { id: R(1), title: 'Competitor push: paid “career tests” in coaching ads', status: 'Reviewed', category: 'Competitor', relevance: 'High', industries: ['EdTech'], source_name: 'Instagram ad library', date_found: day(-9), competitor: 'Coaching chains', summary: 'Several coaching brands advertise paid aptitude tests to Class 10–12 students.', content_angle: 'Lead with “free, no catch” in hooks and captions.', pillars: [P(1), P(3)] },
    ],
  }
}

export const buildKareernxtSeed = () => toSeedRows(records())
