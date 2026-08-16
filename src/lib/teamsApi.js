export const listTeams = async () => {
  const response = await fetch('/api/teams');
  return response.json();
};
export const createTeam = async (name) => {
  const response = await fetch('/api/teams', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
  });
  return response.json();
};