export function getAccountDisplay(input: {
  profileName?: string | null;
  email?: string | null;
  fallbackName: string;
  fallbackInitials: string;
}) {
  const name = input.profileName || input.email?.split('@')[0] || input.fallbackName;
  const initialsSource = input.profileName || input.email || input.fallbackInitials;
  return {
    name,
    initials: initialsSource.slice(0, 2).toUpperCase(),
  };
}
