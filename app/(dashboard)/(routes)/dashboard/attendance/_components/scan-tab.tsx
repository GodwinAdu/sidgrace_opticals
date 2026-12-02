"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ImageIcon, Save, Upload, X, Plus, Image as ImageIcon2 } from "lucide-react";
import { toast } from "sonner";
import { uploadFile } from "@/lib/actions/upload.actions";
import { friendlyError } from "@/lib/helpers/action-error";

interface ScanImage {
    url: string;
    name: string;
    size: number;
    status: "idle" | "uploading" | "done" | "error";
    error?: string;
}

interface ScanData {
    type?: string;
    description?: string;
    findings?: string;
    imageUrls?: string[];
    imageUrl?: string; // backward compat: single image stored on older visits
    date?: string;
}

interface ScanTabProps {
    initialData?: ScanData;
    onSave?: (data: ScanData) => void;
    onChange?: (data: ScanData) => void;
    autoSave?: boolean;
    readOnly?: boolean;
    patientId?: string;
}

const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15MB

export default function ScanTab({ initialData, onSave, onChange, autoSave = false, readOnly = false, patientId }: ScanTabProps) {
    const defaultData = { type: "", description: "", findings: "", imageUrls: [], date: new Date().toISOString().split("T")[0] };

    const [scanData, setScanData] = useState<ScanData>(() => {
        if (!initialData) return defaultData;
        // Backward compat: a legacy scan may be stored as a plain string URL,
        // an object with a single `imageUrl`, or an object with `imageUrls`.
        if (typeof initialData === "string") {
            return { ...defaultData, imageUrls: [initialData] };
        }
        const legacyUrl = initialData.imageUrl && !initialData.imageUrls ? [initialData.imageUrl] : initialData.imageUrls;
        return { ...defaultData, ...initialData, imageUrls: (legacyUrl || defaultData.imageUrls) as string[] };
    });

    const [uploading, setUploading] = useState(false);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null); // expanded image modal

    const handleChange = (field: keyof ScanData, value: string) => {
        const next = { ...scanData, [field]: value };
        setScanData(next);
        onChange?.(next);
    };

    const handleSave = () => {
        if (onSave) onSave(scanData);
    };

    const onFile = async (files?: FileList | File[]) => {
        const fileArray = files ? Array.from(files) : [];
        if (fileArray.length === 0) return;
        if (!patientId) return toast.error("No patient linked to this visit.");
        setUploading(true);
        // Accumulate across the loop: `scanData` from this render is stale after the
        // first upload, so building from it kept only the LAST image of a multi-select.
        let urls = [...(scanData.imageUrls || [])];
        let uploaded = 0;
        try {
            for (const file of fileArray) {
                if (file.size > MAX_FILE_SIZE) {
                    toast.error(`${file.name} too large (max 15MB).`);
                    continue;
                }
                const fd = new FormData();
                fd.append("file", file);
                fd.append("keyHint", patientId);
                const res = await uploadFile(fd);
                urls = [...urls, res.url];
                uploaded++;
                const next = { ...scanData, imageUrls: urls };
                setScanData(next);
                onChange?.(next);
            }
            if (uploaded) toast.success(`${uploaded} image${uploaded === 1 ? "" : "s"} uploaded`);
        } catch (e) {
            toast.error(friendlyError(e, "Upload failed"));
        } finally {
            setUploading(false);
        }
    };

    const removeImage = (index: number) => {
        const next = {
            ...scanData,
            imageUrls: scanData.imageUrls?.filter((_, i) => i !== index),
        };
        setScanData(next);
        onChange?.(next);
    };

    const openPreview = (url: string) => setPreviewUrl(url);
    const closePreview = () => setPreviewUrl(null);

    const renderImage = (url: string, idx: number) => {
        const isPreview = previewUrl === url;
        return (
            <div
                key={idx}
                className={`relative group rounded-xl border overflow-hidden ${isPreview ? "ring-2 ring-blue-500" : ""}`}
                onClick={() => !readOnly && openPreview(url)}
            >
                <img
                    src={url}
                    alt={`Scan ${idx + 1}`}
                    className="w-full h-40 object-cover cursor-pointer"
                    onError={(e) => {
                        // Local fallback (the old external placeholder site needs internet).
                        const img = e.target as HTMLImageElement;
                        if (img.dataset.failed) return;
                        img.dataset.failed = "1";
                        img.src = "data:image/svg+xml;utf8," + encodeURIComponent(
                            '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="100%" height="100%" fill="#f3f4f6"/><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif" font-size="14" fill="#6b7280">Image not available</text></svg>',
                        );
                    }}
                />
                {!readOnly && (
                    <Button
                        variant="destructive"
                        size="sm"
                        className="absolute top-2 right-2 h-7 w-7 p-0 bg-black/60 hover:bg-black/80 text-white"
                        onClick={(e) => { e.stopPropagation(); removeImage(idx); }}
                        aria-label={`Remove image ${idx + 1}`}
                    >
                        <X className="h-3.5 w-3.5" />
                    </Button>
                )}
                <div className="absolute inset-0 bg-black/10 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <ImageIcon2 className="h-5 w-5 text-white" />
                </div>
            </div>
        );
    };

    return (
        <>
            <Card className="dark:bg-gray-800 dark:border-gray-700">
            <CardHeader className="bg-gray-100 dark:bg-gray-700 py-3">
                <div className="flex justify-between items-center">
                    <CardTitle className="text-lg font-bold text-blue-800 dark:text-blue-300">
                        <ImageIcon className="h-5 w-5 inline mr-2" />
                        Scan/Imaging
                    </CardTitle>
                    {!readOnly && !autoSave && (
                        <Button size="sm" onClick={handleSave}>
                            <Save className="h-4 w-4 mr-1" />
                            Save Scan
                        </Button>
                    )}
                </div>
            </CardHeader>
            <CardContent className="p-4">
                <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div>
                            <Label className="dark:text-gray-300 font-medium">Scan Type</Label>
                            <Input
                                disabled={readOnly}
                                placeholder="e.g., X-Ray, MRI, CT Scan, Ultrasound"
                                className="mt-2 dark:bg-gray-700 dark:text-gray-300"
                                value={scanData.type || ""}
                                onChange={(e) => handleChange("type", e.target.value)}
                            />
                        </div>
                        <div>
                            <Label className="dark:text-gray-300 font-medium">Date</Label>
                            <Input
                                disabled={readOnly}
                                type="date"
                                className="mt-2 dark:bg-gray-700 dark:text-gray-300"
                                value={scanData.date || ""}
                                onChange={(e) => handleChange("date", e.target.value)}
                            />
                        </div>
                    </div>
                    <div>
                        <Label className="dark:text-gray-300 font-medium">Description</Label>
                        <Textarea
                            disabled={readOnly}
                            placeholder="Enter description of the scan/imaging"
                            className="mt-2 dark:bg-gray-700 dark:text-gray-300"
                            value={scanData.description || ""}
                            onChange={(e) => handleChange("description", e.target.value)}
                        />
                    </div>
                    <div>
                        <Label className="dark:text-gray-300 font-medium">Findings</Label>
                        <Textarea
                            disabled={readOnly}
                            placeholder="Enter findings from the scan/imaging"
                            className="mt-2 min-h-[150px] dark:bg-gray-700 dark:text-gray-300"
                            value={scanData.findings || ""}
                            onChange={(e) => handleChange("findings", e.target.value)}
                        />
                    </div>
                    {!readOnly && (
                        <div>
                            <Label className="dark:text-gray-300 font-medium">Upload Image(s)</Label>
                            <div className="mt-2 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-xl p-6 text-center hover:border-blue-400 dark:hover:border-blue-500 transition-colors cursor-pointer"
                                onClick={() => document.getElementById("scan-upload")?.click()}
                            >
                                <Upload className="h-8 w-8 mx-auto text-gray-400 dark:text-gray-500" />
                                <p className="mt-2 text-sm font-medium text-gray-600 dark:text-gray-400">Drag and drop image files here, or click to select files</p>
                                <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Supported formats: JPEG, PNG, DICOM. Multiple files allowed. Max 15MB each.</p>
                                <Input
                                    type="file"
                                    className="hidden"
                                    accept="image/*,.dcm"
                                    id="scan-upload"
                                    multiple
                                    onChange={(e) => onFile(e.target.files ?? undefined)}
                                />
                                {uploading && (
                                    <div className="mt-4 flex items-center gap-2">
                                        <div className="h-3 w-3 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
                                        <span className="text-sm text-blue-600 dark:text-blue-400">Uploading…</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                    {(scanData.imageUrls?.length ?? 0) > 0 && (
                        <div>
                            <div className="flex items-center justify-between mb-3">
                                <Label className="dark:text-gray-300 font-medium">Image Preview</Label>
                                <span className="text-xs text-muted-foreground">{scanData?.imageUrls?.length} image(s)</span>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                                {scanData?.imageUrls?.map((url, idx) => renderImage(url, idx))}
                            </div>
                        </div>
                    )}
                </div>
            </CardContent>
        </Card>

       
        {previewUrl && (
            <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm"
                onClick={closePreview}
            >
                <div className="relative w-full h-full max-w-[90vh] max-h-[90vh] flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
                    <Button variant="ghost" size="icon" className="absolute top-0 right-0 -mt-4 -mr-4" onClick={closePreview} aria-label="Close">
                        <X className="h-6 w-6" />
                    </Button>
                    <img src={previewUrl} alt="Expanded scan" className="max-w-full max-h-full object-contain bg-black rounded-lg shadow-2xl" />
                    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 text-white text-sm font-medium">
                        Click anywhere to close
                    </div>
                </div>
            </div>
        )}
        </>
    );
}
