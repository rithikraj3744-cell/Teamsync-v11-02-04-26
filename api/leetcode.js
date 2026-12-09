const PROFILE_QUERY = `query TeamSyncProfile($username: String!) {
  matchedUser(username: $username) {
    profile { ranking }
    submitStatsGlobal { acSubmissionNum { difficulty count } }
  }
}`;

module.exports = async (req, res) => {
  if (req.headers.origin === 'https://localhost') {
    res.setHeader('Access-Control-Allow-Origin', 'https://localhost');
  }
  res.setHeader('Vary', 'Origin');
  if (req.method !== 'GET') return res.status(405).end();
  const username = req.query.username;
  if (typeof username !== 'string' || !/^[a-z\d_-]{1,50}$/i.test(username)) {
    return res.status(400).json({error: 'Enter a valid LeetCode username.'});
  }
  try {
    const upstream = await fetch('https://leetcode.com/graphql', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({query: PROFILE_QUERY, variables: {username}}),
      signal: AbortSignal.timeout(8000)
    });
    if (!upstream.ok) throw new Error('LeetCode HTTP ' + upstream.status);
    const {data, errors} = await upstream.json();
    if (errors?.length || !data) throw new Error('Invalid LeetCode response');
    if (!data.matchedUser) return res.status(404).json({error: 'LeetCode profile not found.'});
    const stats = Object.fromEntries(data.matchedUser.submitStatsGlobal.acSubmissionNum.map(row => [row.difficulty, row.count]));
    if (!['Easy', 'Medium', 'Hard'].every(key => Number.isInteger(stats[key]))) throw new Error('Incomplete LeetCode counts');
    res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60');
    return res.json({easy: stats.Easy, medium: stats.Medium, hard: stats.Hard, total: stats.Easy + stats.Medium + stats.Hard,
      ranking: data.matchedUser.profile?.ranking ?? 0, source: 'leetcode'});
  } catch (error) {
    console.warn('LeetCode sync:', error.message);
    return res.status(502).json({error: 'LeetCode is temporarily unavailable.'});
  }
};
