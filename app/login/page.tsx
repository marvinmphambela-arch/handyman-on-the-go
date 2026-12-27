import AuthForm from "./auth-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  const { role } = await searchParams;
  const requestedRole = role === "customer" || role === "handyman" ? role : undefined;
  return <AuthForm mode="login" requestedRole={requestedRole} />;
}
