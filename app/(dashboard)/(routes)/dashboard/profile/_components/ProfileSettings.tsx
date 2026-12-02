"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Eye, EyeOff, KeyRound, Loader2, Save, ShieldCheck, UserRound } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { changeMyPassword, updateMyProfile, type MyProfile } from "@/lib/actions/profile.actions";

const initials = (name: string) =>
    name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";

const fmtDate = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "—";

const PASSWORD_RULES: { test: (p: string) => boolean; label: string }[] = [
    { test: (p) => p.length >= 8, label: "At least 8 characters" },
    { test: (p) => /[A-Z]/.test(p), label: "An uppercase letter" },
    { test: (p) => /[a-z]/.test(p), label: "A lowercase letter" },
    { test: (p) => /[0-9]/.test(p), label: "A number" },
    { test: (p) => /[^A-Za-z0-9]/.test(p), label: "A special character" },
];

export function ProfileSettings({ profile, initialTab }: { profile: MyProfile; initialTab: "profile" | "password" }) {
    return (
        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
            <AccountSummary profile={profile} />
            <Tabs defaultValue={initialTab} className="space-y-4">
                <TabsList>
                    <TabsTrigger value="profile" className="gap-2"><UserRound className="h-4 w-4" /> Profile</TabsTrigger>
                    <TabsTrigger value="password" className="gap-2"><KeyRound className="h-4 w-4" /> Password</TabsTrigger>
                </TabsList>
                <TabsContent value="profile"><ProfileForm profile={profile} /></TabsContent>
                <TabsContent value="password"><PasswordForm profile={profile} /></TabsContent>
            </Tabs>
        </div>
    );
}

function AccountSummary({ profile }: { profile: MyProfile }) {
    return (
        <Card className="h-fit">
            <CardContent className="flex flex-col items-center gap-3 pt-6 text-center">
                <Avatar className="h-20 w-20">
                    <AvatarFallback className="text-2xl">{initials(profile.fullName)}</AvatarFallback>
                </Avatar>
                <div>
                    <p className="text-lg font-semibold">{profile.fullName}</p>
                    <p className="text-sm text-muted-foreground">@{profile.username}</p>
                </div>
                <Badge variant="secondary" className="capitalize">{profile.role}</Badge>
            </CardContent>
            <CardContent className="space-y-2 border-t pt-4 text-sm">
                <Row label="Department" value={profile.departmentName || "—"} />
                {profile.specialization && <Row label="Specialization" value={profile.specialization} />}
                {profile.licenseNumber && <Row label="License no." value={profile.licenseNumber} />}
                <Row label="Started" value={fmtDate(profile.startDate)} />
                <Row label="Last sign-in" value={fmtDate(profile.lastLogin)} />
                <p className="pt-2 text-xs text-muted-foreground">
                    Role, department, username and license are managed by an administrator.
                </p>
            </CardContent>
        </Card>
    );
}

function Row({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">{label}</span>
            <span className="text-right font-medium">{value}</span>
        </div>
    );
}

function ProfileForm({ profile }: { profile: MyProfile }) {
    const router = useRouter();
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState({
        fullName: profile.fullName,
        email: profile.email,
        phone: profile.phone,
        gender: profile.gender || "prefer-not-to-say",
        dateOfBirth: profile.dateOfBirth ? profile.dateOfBirth.slice(0, 10) : "",
        address: profile.address,
        city: profile.city,
        state: profile.state,
        zipCode: profile.zipCode,
        country: profile.country,
        bio: profile.bio,
    });
    const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setForm((f) => ({ ...f, [key]: e.target.value }));

    const onSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        try {
            const res = await updateMyProfile({ ...form, dateOfBirth: form.dateOfBirth || null });
            if (res.success) {
                toast.success("Profile saved");
                router.refresh();
            } else {
                toast.error("Could not save profile", { description: res.error });
            }
        } catch {
            toast.error("Could not save profile", { description: "Please try again." });
        } finally {
            setSaving(false);
        }
    };

    return (
        <form onSubmit={onSubmit}>
            <Card>
                <CardHeader>
                    <CardTitle>Personal details</CardTitle>
                    <CardDescription>Update how your name and contact details appear in the system.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2">
                    <Field id="fullName" label="Full name" required>
                        <Input id="fullName" value={form.fullName} onChange={set("fullName")} required minLength={2} autoComplete="name" />
                    </Field>
                    <Field id="email" label="Email" required>
                        <Input id="email" type="email" value={form.email} onChange={set("email")} required autoComplete="email" />
                    </Field>
                    <Field id="phone" label="Phone">
                        <Input id="phone" type="tel" value={form.phone} onChange={set("phone")} autoComplete="tel" />
                    </Field>
                    <Field id="gender" label="Gender">
                        <Select value={form.gender} onValueChange={(v) => setForm((f) => ({ ...f, gender: v }))}>
                            <SelectTrigger id="gender"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="male">Male</SelectItem>
                                <SelectItem value="female">Female</SelectItem>
                                <SelectItem value="other">Other</SelectItem>
                                <SelectItem value="prefer-not-to-say">Prefer not to say</SelectItem>
                            </SelectContent>
                        </Select>
                    </Field>
                    <Field id="dateOfBirth" label="Date of birth">
                        <Input id="dateOfBirth" type="date" value={form.dateOfBirth} onChange={set("dateOfBirth")} max={new Date().toISOString().slice(0, 10)} />
                    </Field>
                    <Field id="country" label="Country">
                        <Input id="country" value={form.country} onChange={set("country")} autoComplete="country-name" />
                    </Field>
                    <div className="sm:col-span-2">
                        <Field id="address" label="Address">
                            <Input id="address" value={form.address} onChange={set("address")} autoComplete="street-address" />
                        </Field>
                    </div>
                    <Field id="city" label="City">
                        <Input id="city" value={form.city} onChange={set("city")} autoComplete="address-level2" />
                    </Field>
                    <Field id="state" label="Region / State">
                        <Input id="state" value={form.state} onChange={set("state")} autoComplete="address-level1" />
                    </Field>
                    <div className="sm:col-span-2">
                        <Field id="bio" label="About me">
                            <Textarea id="bio" value={form.bio} onChange={set("bio")} rows={3} maxLength={1000} />
                        </Field>
                    </div>
                </CardContent>
                <CardFooter className="justify-end">
                    <Button type="submit" disabled={saving}>
                        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                        Save changes
                    </Button>
                </CardFooter>
            </Card>
        </form>
    );
}

function PasswordForm({ profile }: { profile: MyProfile }) {
    const [current, setCurrent] = useState("");
    const [next, setNext] = useState("");
    const [confirm, setConfirm] = useState("");
    const [show, setShow] = useState(false);
    const [saving, setSaving] = useState(false);

    const rulesOk = PASSWORD_RULES.every((r) => r.test(next));
    const matches = next.length > 0 && next === confirm;

    const onSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!rulesOk) { toast.error("The new password doesn't meet the requirements"); return; }
        if (!matches) { toast.error("The new passwords don't match"); return; }
        setSaving(true);
        try {
            const res = await changeMyPassword({ currentPassword: current, newPassword: next });
            if (res.success) {
                toast.success("Password changed", { description: "Use your new password the next time you sign in." });
                setCurrent(""); setNext(""); setConfirm("");
            } else {
                toast.error("Could not change password", { description: res.error });
            }
        } catch {
            toast.error("Could not change password", { description: "Please try again." });
        } finally {
            setSaving(false);
        }
    };

    const type = show ? "text" : "password";
    return (
        <form onSubmit={onSubmit}>
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5" /> Change password</CardTitle>
                    <CardDescription>
                        {profile.requirePasswordChange
                            ? "Your administrator asked you to set a new password."
                            : profile.passwordUpdatedAt
                                ? `Last changed on ${fmtDate(profile.passwordUpdatedAt)}.`
                                : "Choose a strong password that you don't use anywhere else."}
                    </CardDescription>
                </CardHeader>
                <CardContent className="grid max-w-md gap-4">
                    <Field id="currentPassword" label="Current password" required>
                        <Input id="currentPassword" type={type} value={current} onChange={(e) => setCurrent(e.target.value)} required autoComplete="current-password" />
                    </Field>
                    <Field id="newPassword" label="New password" required>
                        <Input id="newPassword" type={type} value={next} onChange={(e) => setNext(e.target.value)} required autoComplete="new-password" aria-describedby="password-rules" />
                    </Field>
                    <ul id="password-rules" className="grid gap-1 text-xs" aria-live="polite">
                        {PASSWORD_RULES.map((r) => {
                            const ok = r.test(next);
                            return (
                                <li key={r.label} className={ok ? "text-green-700" : "text-muted-foreground"}>
                                    {ok ? "✓" : "•"} {r.label}
                                </li>
                            );
                        })}
                    </ul>
                    <Field id="confirmPassword" label="Confirm new password" required>
                        <Input id="confirmPassword" type={type} value={confirm} onChange={(e) => setConfirm(e.target.value)} required autoComplete="new-password" />
                    </Field>
                    {confirm.length > 0 && !matches && <p className="text-xs text-red-600" role="alert">The passwords don&apos;t match.</p>}
                    <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => setShow((s) => !s)}>
                        {show ? <EyeOff className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
                        {show ? "Hide passwords" : "Show passwords"}
                    </Button>
                </CardContent>
                <CardFooter className="justify-end">
                    <Button type="submit" disabled={saving || !current || !rulesOk || !matches}>
                        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
                        Change password
                    </Button>
                </CardFooter>
            </Card>
        </form>
    );
}

function Field({ id, label, required, children }: { id: string; label: string; required?: boolean; children: React.ReactNode }) {
    return (
        <div className="grid gap-2">
            <Label htmlFor={id}>
                {label} {required && <span className="text-red-500" aria-hidden="true">*</span>}
            </Label>
            {children}
        </div>
    );
}
