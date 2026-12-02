import { redirect } from "next/navigation";
import { Separator } from "@/components/ui/separator";
import Heading from "@/app/components/Heading";
import { getMyProfile } from "@/lib/actions/profile.actions";
import { ProfileSettings } from "./_components/ProfileSettings";

export const metadata = { title: "My Profile" };

type SearchParams = Promise<{ tab?: string }>;

const page = async ({ searchParams }: { searchParams: SearchParams }) => {
    const profile = await getMyProfile();
    if (!profile) redirect("/sign-in");

    const { tab } = await searchParams;

    return (
        <>
            <Heading title="My Profile" description="Your personal details and password." />
            <Separator />
            <div className="pt-4">
                <ProfileSettings profile={profile} initialTab={tab === "password" ? "password" : "profile"} />
            </div>
        </>
    );
};

export default page;
