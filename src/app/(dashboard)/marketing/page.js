'use client';

import React, { useState, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { useAuth } from '@/lib/AuthContext';
import AssetCard, { pauseAllVideos } from '@/components/AssetCard';
import { Megaphone, RefreshCw, X, Download, ExternalLink, Pencil, Copy, Check, Trash2, Plus } from 'lucide-react';

// Publishing platforms (order drives the dropdown and the 3x2 pending grid)
const PLATFORMS = [
  { key: 'pensala', label: 'Pensala Web', mark: 'P', color: '#109FC6', boostable: false, idLabel: 'Post ID' },
  { key: 'facebook', label: 'Facebook', mark: 'f', color: '#1877F2', boostable: true, idLabel: 'Post ID' },
  { key: 'youtube', label: 'YouTube', mark: '▶', color: '#FF0000', boostable: true, idLabel: 'Video ID' },
  { key: 'instagram', label: 'Instagram', mark: 'IG', color: '#E1306C', boostable: true, idLabel: 'Post ID' },
  { key: 'tiktok', label: 'TikTok', mark: '♪', color: '#111827', boostable: true, idLabel: 'Video ID' },
  { key: 'linkedin', label: 'LinkedIn', mark: 'in', color: '#0A66C2', boostable: true, idLabel: 'Post ID' }
];
const PLATFORM_KEYS = PLATFORMS.map(p => p.key);

// A platform counts as published as soon as its URL or Post/Video ID is non-empty (trimmed).
// Shape (same for all 6 platforms): asset.publishing[platform] = { url, id, boosted }
const isPlatformPublished = (asset, platform) => {
  const entry = asset?.publishing?.[platform];
  return !!((entry?.url && String(entry.url).trim()) || (entry?.id && String(entry.id).trim()));
};
// Trimmed, non-empty, de-duplicated Ad IDs (tolerates missing/legacy data)
const cleanAdIds = (adIds) => (Array.isArray(adIds) ? adIds : [])
  .map(id => String(id ?? '').trim())
  .filter((id, i, all) => id && all.indexOf(id) === i);
// Boosted when the checkbox is on OR at least one Ad ID is saved
const isPlatformBoosted = (asset, platform) => {
  const entry = asset?.publishing?.[platform];
  return entry?.boosted === true || cleanAdIds(entry?.ad_ids).length > 0;
};
const countPendingPlatforms = (asset) => PLATFORM_KEYS.filter(p => !isPlatformPublished(asset, p)).length;

// Requirement IDs are only unique within a project, so assets are always matched by both IDs
const isSameAsset = (asset, projectId, assetId) =>
  !!asset && asset.projectId === projectId && asset.id === assetId;

// Newest-first sort key: uploadedAt -> 13-digit ms timestamp in the file name -> project stage_updated_at
const toTime = (value) => {
  const t = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(t) ? 0 : t;
};
const getAssetSortTime = (asset) => {
  const uploaded = toTime(asset.uploadedAt);
  if (uploaded) return uploaded;
  const fileName = String(asset.url || '').split(/[?#]/)[0].split('/').pop();
  const match = fileName.match(/(?:^|[^\d])(1[5-9]\d{11}|2\d{12})(?=[^\d]|$)/);
  if (match) return Number(match[1]);
  return toTime(asset.stageUpdatedAt);
};

// Card column count, matching the previous md/lg/xl breakpoints (1 / 2 / 3 / 4 columns)
const COLUMN_QUERIES = [
  ['(min-width: 1280px)', 4],
  ['(min-width: 1024px)', 3],
  ['(min-width: 768px)', 2]
];
const subscribeToColumns = (onChange) => {
  const lists = COLUMN_QUERIES.map(([q]) => window.matchMedia(q));
  lists.forEach(l => l.addEventListener('change', onChange));
  return () => lists.forEach(l => l.removeEventListener('change', onChange));
};
const getColumnCount = () => COLUMN_QUERIES.find(([q]) => window.matchMedia(q).matches)?.[1] || 1;
const getServerColumnCount = () => 4;

// Small icon button that copies a value and briefly shows a check mark
function CopyButton({ value, label = 'Copy' }) {
  const [copied, setCopied] = useState(false);
  const text = String(value ?? '').trim();
  const handleCopy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.error('Copy failed:', err);
    }
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      disabled={!text}
      title={text ? (copied ? 'Copied!' : label) : 'Nothing to copy'}
      aria-label={label}
      className={`p-1.5 rounded-md transition shrink-0 ${
        copied
          ? 'text-emerald-600 bg-emerald-50'
          : text
            ? 'text-slate-400 hover:text-[#109FC6] hover:bg-[#CCE9F1]/50 cursor-pointer'
            : 'text-slate-200 cursor-not-allowed'
      }`}
    >
      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

// Text/URL input with inline copy (and open-link for URLs) actions
function ActionInput({ label, value, onChange, placeholder, isUrl = false }) {
  const text = String(value ?? '').trim();
  return (
    <div className="flex flex-col gap-1 min-w-0">
      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{label}</label>
      <div className="flex items-center rounded-xl border border-slate-200 bg-white focus-within:border-[#109FC6] focus-within:ring-2 focus-within:ring-[#109FC6]/20 transition">
        <input
          type={isUrl ? 'url' : 'text'}
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="flex-1 min-w-0 bg-transparent px-3 py-2.5 text-xs text-[#023A51] placeholder-slate-400 focus:outline-none"
        />
        <div className="flex items-center gap-0.5 pr-1.5">
          {isUrl && text && (
            <a
              href={text}
              target="_blank"
              rel="noopener noreferrer"
              title="Open link in new tab"
              aria-label="Open link in new tab"
              className="p-1.5 rounded-md text-slate-400 hover:text-[#109FC6] hover:bg-[#CCE9F1]/50 transition shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <CopyButton value={value} label={`Copy ${label}`} />
        </div>
      </div>
    </div>
  );
}

// Publishing status pill for a platform, based on the current (unsaved) draft
function PlatformStatusPill({ draft, platform }) {
  const asset = { publishing: draft };
  if (isPlatformBoosted(asset, platform)) {
    return <span className="px-2 py-0.5 rounded-full bg-[#109FC6] text-white text-[9px] font-black uppercase tracking-wider">⚡ Boosted</span>;
  }
  if (isPlatformPublished(asset, platform)) {
    return <span className="px-2 py-0.5 rounded-full bg-[#CCE9F1] text-[#023A51] text-[9px] font-black uppercase tracking-wider">✓ Published</span>;
  }
  return <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[9px] font-black uppercase tracking-wider">Pending</span>;
}

// Compact segmented toggle used in the command bar
function SegmentedFilter({ label, value, onChange, options, title }) {
  return (
    <div className="flex items-center gap-2" title={title}>
      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</span>
      <div className="flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200">
        {options.map(opt => (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wide transition cursor-pointer select-none ${
              value === opt.value
                ? 'bg-white text-[#109FC6] shadow-sm'
                : 'text-slate-500 hover:text-[#023A51]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function MarketingContentPage() {
  const { profile } = useAuth();
  const isAdmin = profile?.role?.toLowerCase() === 'admin';

  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const pageRef = useRef(1);
  const [teacherFilter, setTeacherFilter] = useState('all');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [publishFilter, setPublishFilter] = useState('all'); // 'all' | 'pending' | 'published'
  const [boostFilter, setBoostFilter] = useState('all'); // 'all' | 'boosted' | 'not_boosted'
  const [searchQuery, setSearchQuery] = useState('');
  // Publishing modal: target is { projectId, assetId }; edits go to a local draft until Save & Close
  const [publishingTarget, setPublishingTarget] = useState(null);
  const [publishingDraft, setPublishingDraft] = useState({});
  const [isSavingPublishing, setIsSavingPublishing] = useState(false);
  const [publishingSaveError, setPublishingSaveError] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [selectedAssetForDetails, setSelectedAssetForDetails] = useState(null);
  const [isAutoPublishing, setIsAutoPublishing] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editedTitle, setEditedTitle] = useState('');
  const [isUpdatingTitle, setIsUpdatingTitle] = useState(false);

  const projects = items;
  const setProjects = setItems;

  // Stop any background video/audio before showing a modal
  const openAssetDetails = (asset) => {
    pauseAllVideos();
    setSelectedAssetForDetails(asset);
  };
  const openPublishingModal = (asset) => {
    if (!asset) return;
    pauseAllVideos();
    setPublishingTarget({ projectId: asset.projectId, assetId: asset.id });
    setPublishingDraft(JSON.parse(JSON.stringify(asset.publishing || {})));
    setPublishingSaveError(null);
  };
  const closePublishingModal = () => {
    setPublishingTarget(null);
    setPublishingDraft({});
    setPublishingSaveError(null);
  };

  useEffect(() => {
    if (selectedAssetForDetails) {
      setEditedTitle(selectedAssetForDetails.title || '');
      setIsEditingTitle(false);
    }
  }, [selectedAssetForDetails]);

  // Fetch projects from supabase with pagination (12 items per page)
  const fetchProjects = async (pageNumber = 1) => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const from = (pageNumber - 1) * 12;
      const to = from + 11;

      // Stable ordering so rows don't shift between pages after an update
      const { data, error } = await supabase
        .from('content_projects')
        .select('*')
        .order('id', { ascending: true })
        .range(from, to);

      if (error) throw error;

      const fetchedCount = data?.length || 0;

      setItems(prev => {
        if (pageNumber === 1) {
          return data || [];
        } else {
          const combined = [...prev, ...(data || [])];
          const unique = combined.filter((item, index, self) => 
            self.findIndex(i => i.id === item.id) === index
          );
          return unique;
        }
      });

      setPage(pageNumber);
      
      if (fetchedCount < 12) {
        setHasMore(false);
      } else {
        setHasMore(true);
      }
    } catch (err) {
      if (isSupabaseConfigured) {
        // Never replace live data with the local cache: keep what's loaded and show the error
        console.error('Failed to load marketing projects from Supabase:', err);
        setFetchError(err?.message || 'Unknown error');
        return;
      }
      // Local mock mode only (no Supabase credentials)
      console.error('Fetch failed, loading mock projects:', err);
      if (typeof window !== 'undefined') {
        const val = localStorage.getItem('mock_content_projects');
        let parsed = null;
        if (val) {
          try {
            parsed = JSON.parse(val);
          } catch (e) {
            console.error('Failed to parse mock_content_projects:', e);
          }
        }
        if (parsed) {
          const from = (pageNumber - 1) * 12;
          const to = from + 12;
          const paginatedMock = parsed.slice(from, to);

          setItems(prev => {
            if (pageNumber === 1) {
              return paginatedMock;
            } else {
              const combined = [...prev, ...paginatedMock];
              const unique = combined.filter((item, index, self) => 
                self.findIndex(i => i.id === item.id) === index
              );
              return unique;
            }
          });

          setPage(pageNumber);

          if (paginatedMock.length < 12) {
            setHasMore(false);
          } else {
            setHasMore(true);
          }
        } else {
          // Initialize mock if none exists
          const initial = [
            {
              id: '6',
              project_name: 'History of Sri Lanka (Grade 10)',
              teacher_name: 'Mr. W. Jayasinghe',
              teacher_contact_number: '+94 77 999 8888',
              current_status: 'Published',
              start_date: new Date(Date.now() - 86400000 * 15).toISOString(),
              end_date: new Date(Date.now() - 86400000 * 10).toISOString(),
              meeting_date: new Date(Date.now() - 86400000 * 15).toISOString(),
              script_link: 'https://docs.google.com/document/d/6',
              shoot_date: new Date(Date.now() - 86400000 * 12).toISOString(),
              shoot_location: 'Sigiriya Site',
              costume_info: 'Traditional wear',
              raw_materials_link: 'https://drive.google.com/drive/6',
              final_assets_link: 'https://drive.google.com/drive/6-final',
              published_urls: 'https://youtube.com/watch?v=pensala-history',
              asset_requirements: [
                {
                  id: 'req1',
                  type: 'Image',
                  title: 'YouTube Thumbnail',
                  specs: '1920x1080',
                  description: 'Engaging history thumbnail',
                  status: 'Uploaded',
                  url: 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=400',
                  publishing: {
                    youtube: { url: 'https://youtube.com/watch?v=pensala-history', boosted: false }
                  }
                },
                {
                  id: 'req2',
                  type: 'Video',
                  title: 'Grade 10 Video Lesson',
                  specs: '1080p',
                  description: 'Main lecture video',
                  status: 'Pending',
                  url: '',
                  publishing: {}
                }
              ]
            }
          ];
          localStorage.setItem('mock_content_projects', JSON.stringify(initial));
          setItems(initial);
          setHasMore(false);
        }
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    pageRef.current = page;
  }, [page]);

  // Initial load only. "Load More" calls fetchProjects(page + 1) directly and appends.
  useEffect(() => {
    fetchProjects(1);

    // Cross-tab sync from the local mock DB; ignored when Supabase is configured
    if (typeof window !== 'undefined' && !isSupabaseConfigured) {
      const handleSync = () => {
        const val = localStorage.getItem('mock_content_projects');
        if (val) {
          try {
            const parsed = JSON.parse(val);
            if (Array.isArray(parsed)) {
              setItems(parsed.slice(0, pageRef.current * 12));
            }
          } catch (e) {
            console.error('Failed to parse sync mock_content_projects:', e);
          }
        }
      };
      window.addEventListener('mock-db-updated', handleSync);
      return () => window.removeEventListener('mock-db-updated', handleSync);
    }
  }, []);

  // Update one asset (matched by projectId + assetId) inside its project, locally and in Supabase
  const updateProjectRequirements = async (projectId, assetId, updateFn) => {
    const projectToUpdate = projects.find(p => p.id === projectId);
    if (!projectToUpdate) return;

    const updatedRequirements = (projectToUpdate.asset_requirements || []).map(req =>
      req.id === assetId ? updateFn(req) : req
    );

    try {
      // Optimistic state update
      setProjects(prev => prev.map(p =>
        p.id === projectId ? { ...p, asset_requirements: updatedRequirements } : p
      ));

      // Supabase update
      const { data, error } = await supabase
        .from('content_projects')
        .update({ asset_requirements: updatedRequirements })
        .eq('id', projectId)
        .select('id');

      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('No rows were updated. You may not have permission to edit this project.');
      }
    } catch (err) {
      console.error('Failed to update asset requirements:', err);
      alert('Error updating asset: ' + err.message);
      fetchProjects(1);
    }
  };

  // Helper actions mapped to AssetCard (all matched by projectId + assetId)
  const handleUpdateAssetStaffNote = (projectId, assetId, value) => {
    updateProjectRequirements(projectId, assetId, (req) => ({ ...req, staff_note: value }));
  };

  const handleUpdateAssetVideoUrl = (projectId, assetId, value) => {
    updateProjectRequirements(projectId, assetId, (req) => ({
      ...req,
      url: value,
      status: value ? 'Uploaded' : 'Pending',
      // New link -> record when it was added
      uploadedAt: value && value !== req.url ? new Date().toISOString() : req.uploadedAt
    }));
  };

  const handleUploadAsset = async (projectId, assetId, file, isThumbnail = false) => {
    if (!file) return;
    if (!allAssets.some(a => isSameAsset(a, projectId, assetId))) return;

    setIsUploading(true);
    try {
      const fileExt = file.name.split('.').pop();
      const uniqueId = Math.random().toString(36).substring(2, 6);
      const suffix = isThumbnail ? '_thumb_' : '';
      const filePath = `projects/${projectId}/${assetId}${suffix}_${Date.now()}_${uniqueId}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from('project-assets')
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: true
        });

      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage
        .from('project-assets')
        .getPublicUrl(filePath);

      const publicUrl = urlData.publicUrl;

      await updateProjectRequirements(projectId, assetId, (req) =>
        isThumbnail
          ? { ...req, thumbnailUrl: publicUrl }
          : { ...req, url: publicUrl, status: 'Uploaded', uploadedAt: new Date().toISOString() }
      );
    } catch (err) {
      console.error('Error uploading asset:', err);
      alert('Upload failed: ' + (err.message || err));
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteAssetFile = (projectId, assetId) => {
    updateProjectRequirements(projectId, assetId, (req) => ({ ...req, url: '', status: 'Pending' }));
  };

  const handleDeleteAssetThumbnail = (projectId, assetId) => {
    updateProjectRequirements(projectId, assetId, (req) => ({ ...req, thumbnailUrl: '' }));
  };

  const handleUpdateTitle = async (newTitle) => {
    if (!selectedAssetForDetails) return;
    if (!newTitle || !newTitle.trim()) {
      alert('Title cannot be empty');
      return;
    }
    
    setIsUpdatingTitle(true);
    try {
      const requirementId = selectedAssetForDetails.id;
      const projectId = selectedAssetForDetails.projectId;
      
      const projectToUpdate = projects.find(p => p.id === projectId);
      if (projectToUpdate) {
        const updatedRequirements = (projectToUpdate.asset_requirements || []).map(r => {
          if (r.id === requirementId) {
            return { ...r, title: newTitle.trim() };
          }
          return r;
        });

        // 1. Database Update
        const { error } = await supabase
          .from('content_projects')
          .update({ asset_requirements: updatedRequirements })
          .eq('id', projectId);

        if (error) throw error;

        // 2. State update
        setProjects(prev => prev.map(p => {
          if (p.id === projectId) {
            return { ...p, asset_requirements: updatedRequirements };
          }
          return p;
        }));

        // 3. Update active modal requirement state
        setSelectedAssetForDetails(prev => {
          if (prev && prev.id === requirementId) {
            return { ...prev, title: newTitle.trim() };
          }
          return prev;
        });

        setIsEditingTitle(false);
      }
    } catch (err) {
      console.error('Failed to update asset title:', err);
      alert('Failed to update title: ' + err.message);
    } finally {
      setIsUpdatingTitle(false);
    }
  };

  const handleAutoPublish = async (req) => {
    setIsAutoPublishing(true);
    try {
      const caption = req.staff_note || req.description || '';
      
      const isVideo = req.type?.toLowerCase() === 'video';
      const mediaUrl = isVideo ? (req.url || '') : (req.url || req.thumbnailUrl || '');
      const calculatedMediaType = isVideo ? 'video' : 'photo';

      const response = await fetch('http://104.248.151.2:5678/webhook-test/publish-marketing-content', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          caption,
          platform: 'Facebook',
          mediaUrl,
          mediaType: calculatedMediaType,
        }),
      });

      if (response.ok) {
        alert('Successfully triggered auto-publish to Facebook!');
      } else {
        const errorText = await response.text();
        alert('Auto-publish failed: ' + errorText);
      }
    } catch (err) {
      console.error('Auto-publish request error:', err);
      alert('Error triggering auto-publish: ' + err.message);
    } finally {
      setIsAutoPublishing(false);
    }
  };

  // Edit a single field in the publishing draft (no network call per keystroke)
  const updatePublishingDraft = (platform, field, value) => {
    setPublishingDraft(prev => ({
      ...prev,
      [platform]: { ...(prev?.[platform] || {}), [field]: value }
    }));
  };

  // Ad ID rows live in the draft (empty rows are dropped on save)
  const updateDraftAdIds = (platform, updater) => {
    setPublishingDraft(prev => {
      const current = Array.isArray(prev?.[platform]?.ad_ids) ? prev[platform].ad_ids : [];
      return { ...prev, [platform]: { ...(prev?.[platform] || {}), ad_ids: updater(current) } };
    });
  };

  // Boost checkbox: unchecking also clears Ad IDs (otherwise the platform would still count as boosted)
  const toggleDraftBoost = (platform, checked) => {
    if (checked) {
      updatePublishingDraft(platform, 'boosted', true);
      return;
    }
    const savedIds = cleanAdIds(publishingDraft?.[platform]?.ad_ids);
    if (savedIds.length > 0 && !window.confirm(`Remove ${savedIds.length} Ad ID${savedIds.length > 1 ? 's' : ''} and mark as not boosted?`)) {
      return;
    }
    setPublishingDraft(prev => ({
      ...prev,
      [platform]: { ...(prev?.[platform] || {}), boosted: false, ad_ids: [] }
    }));
  };

  // Save & Close: one Supabase write for the exact project + asset, then update local state
  const handleSavePublishing = async () => {
    if (!publishingTarget) return;
    const { projectId, assetId } = publishingTarget;
    const project = projects.find(p => p.id === projectId);
    if (!project) {
      setPublishingSaveError('Could not find this asset\'s project. Refresh and try again.');
      return;
    }

    // Trim text fields before saving
    const cleanedPublishing = {};
    Object.entries(publishingDraft || {}).forEach(([platform, entry]) => {
      const next = { ...(entry || {}) };
      if (typeof next.url === 'string') next.url = next.url.trim();
      if (typeof next.id === 'string') next.id = next.id.trim();
      if (next.ad_ids !== undefined) next.ad_ids = cleanAdIds(next.ad_ids);
      cleanedPublishing[platform] = next;
    });

    const updatedRequirements = (project.asset_requirements || []).map(r =>
      r.id === assetId ? { ...r, publishing: cleanedPublishing } : r
    );

    setIsSavingPublishing(true);
    setPublishingSaveError(null);
    try {
      const { data, error } = await supabase
        .from('content_projects')
        .update({ asset_requirements: updatedRequirements })
        .eq('id', projectId)
        .select('id');

      if (error) throw error;
      // Supabase returns no error when RLS blocks an update, just zero rows
      if (!data || data.length === 0) {
        throw new Error('No rows were updated. You may not have permission to edit this project.');
      }

      // Update local state immediately so badges, counts and filters recalculate
      setProjects(prev => prev.map(p =>
        p.id === projectId ? { ...p, asset_requirements: updatedRequirements } : p
      ));
      setSelectedAssetForDetails(prev =>
        isSameAsset(prev, projectId, assetId) ? { ...prev, publishing: cleanedPublishing } : prev
      );
      closePublishingModal();
    } catch (err) {
      console.error('Failed to save publishing details:', err);
      setPublishingSaveError(err?.message || 'Failed to save publishing details.');
    } finally {
      setIsSavingPublishing(false);
    }
  };

  const handleDeleteAssetRequirement = async (projectId, assetId) => {
    const projectToUpdate = projects.find(p => p.id === projectId);
    if (!projectToUpdate) return;

    const updatedRequirements = (projectToUpdate.asset_requirements || []).filter(req => req.id !== assetId);

    try {
      setProjects(prev => prev.map(p =>
        p.id === projectId ? { ...p, asset_requirements: updatedRequirements } : p
      ));

      const { data, error } = await supabase
        .from('content_projects')
        .update({ asset_requirements: updatedRequirements })
        .eq('id', projectId)
        .select('id');

      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('No rows were updated. You may not have permission to edit this project.');
      }
    } catch (err) {
      console.error('Failed to delete asset requirement:', err);
      alert('Error: ' + err.message);
      fetchProjects(1);
    }
  };

  const handleDownloadAssetFile = async (url, title) => {
    if (!url) return;
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Network response was not ok');
      const blob = await response.blob();
      const localUrl = window.URL.createObjectURL(blob);

      const link = document.createElement('a');
      link.href = localUrl;
      const cleanTitle = (title || 'asset').replace(/[^a-z0-9]/gi, '_').toLowerCase();
      link.download = `${cleanTitle}.jpg`;
      document.body.appendChild(link);
      link.click();

      document.body.removeChild(link);
      window.URL.revokeObjectURL(localUrl);
    } catch (error) {
      console.error('Forced download failed, falling back to open in new tab:', error);
      window.open(url, '_blank');
    }
  };

  // Flatten asset requirements from all projects (ignoring status)
  // Only include assets that are successfully uploaded and approved
  const allAssets = useMemo(() => {
    const list = [];
    projects.forEach(project => {
      const requirements = project.asset_requirements || [];
      requirements.forEach(req => {
        const isUploaded = req.status === 'Uploaded' || !!req.url;
        if (isUploaded && req.isApproved === true) {
          list.push({
            ...req,
            projectId: project.id,
            projectName: project.project_name,
            courseName: project.course_name || null,
            teacherName: project.teacher_name,
            projectStatus: project.current_status,
            stageUpdatedAt: project.stage_updated_at || null
          });
        }
      });
    });
    return list;
  }, [projects]);

  // Teacher dropdown options from loaded assets
  // (derived values below are cheap, so they're computed per render rather than memoized)
  const teacherOptions = [...new Set(
    allAssets.map(asset => (asset.teacherName || '').trim()).filter(Boolean)
  )].sort((a, b) => a.localeCompare(b));

  // Teacher + search context (drives the platform cards and the final list)
  const query = searchQuery.trim().toLowerCase();
  const contextAssets = allAssets.filter(asset => {
    if (teacherFilter !== 'all' && (asset.teacherName || '').trim() !== teacherFilter) return false;
    if (query) {
      const matchProject = (asset.projectName || '').toLowerCase().includes(query);
      const matchTeacher = (asset.teacherName || '').toLowerCase().includes(query);
      const matchTitle = (asset.title || '').toLowerCase().includes(query);
      if (!matchProject && !matchTeacher && !matchTitle) return false;
    }
    return true;
  });

  // Per platform: Publish Pending = not published; Boost Pending = not boosted yet
  // (published or not, since leads ads are often created before posting to the page)
  const platformStats = Object.fromEntries(
    PLATFORMS.map(({ key, boostable }) => [key, {
      publishPending: contextAssets.filter(asset => !isPlatformPublished(asset, key)).length,
      boostPending: boostable
        ? contextAssets.filter(asset => !isPlatformBoosted(asset, key)).length
        : 0
    }])
  );

  // Final list: context + publish status + boosted status (the two checks are independent).
  // A selected platform (via the cards) scopes the publish/boost checks to that platform;
  // with no platform selected, Pending = still pending on at least one platform,
  // Published = live on at least one platform, Boosted = boosted on at least one boostable platform.
  const scope = platformFilter === 'all' ? PLATFORM_KEYS : [platformFilter];
  const boostScope = scope.filter(key => PLATFORMS.find(p => p.key === key)?.boostable);

  const displayedAssets = contextAssets.filter(asset => {
    if (publishFilter === 'pending' && !scope.some(p => !isPlatformPublished(asset, p))) return false;
    if (publishFilter === 'published' && !scope.some(p => isPlatformPublished(asset, p))) return false;

    const boosted = boostScope.some(p => isPlatformBoosted(asset, p));
    if (boostFilter === 'boosted' && !boosted) return false;
    if (boostFilter === 'not_boosted' && boosted) return false;

    return true;
  });

  // Newest uploads first (Array.prototype.sort is stable, so ties keep their order)
  const sortedAssets = [...displayedAssets].sort((a, b) => getAssetSortTime(b) - getAssetSortTime(a));

  // Row-by-row masonry: card i goes to column i % N, so the N newest cards form the top row
  const columnCount = useSyncExternalStore(subscribeToColumns, getColumnCount, getServerColumnCount);
  const cardColumns = Array.from({ length: columnCount }, (_, col) =>
    sortedAssets.filter((_, i) => i % columnCount === col)
  );

  const hasActiveFilters =
    teacherFilter !== 'all' ||
    platformFilter !== 'all' ||
    publishFilter !== 'all' ||
    boostFilter !== 'all' ||
    searchQuery.trim() !== '';

  const resetFilters = () => {
    setTeacherFilter('all');
    setPlatformFilter('all');
    setPublishFilter('all');
    setBoostFilter('all');
    setSearchQuery('');
  };

  // Platform card: platform + Pending Publish; click again to clear
  const handlePlatformCardClick = (key) => {
    const isSame = platformFilter === key && publishFilter === 'pending' && boostFilter === 'all';
    setPlatformFilter(isSame ? 'all' : key);
    setPublishFilter(isSame ? 'all' : 'pending');
    setBoostFilter('all');
  };

  // Boost badge: platform + All publish states + Not Boosted; click again to clear
  const handleBoostBadgeClick = (e, key) => {
    e.stopPropagation();
    const isSame = platformFilter === key && publishFilter === 'all' && boostFilter === 'not_boosted';
    setPlatformFilter(isSame ? 'all' : key);
    setPublishFilter('all');
    setBoostFilter(isSame ? 'all' : 'not_boosted');
  };

  return (
    <div className="flex-grow flex flex-col min-w-0 h-full overflow-hidden">
      
      {/* 1. Header Bar */}
      <header className="bg-white border-b border-slate-200 px-8 py-5 flex items-center justify-between shrink-0 z-10 shadow-sm">
        <div className="flex flex-col">
          <h2 className="text-md sm:text-lg font-black tracking-tight text-[#1F2937] flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#109FC6]" />
            Content
          </h2>
          <p className="text-[11px] sm:text-xs text-slate-500 font-semibold mt-0.5">
            Manage live deliverables and publishing statuses for completed course projects.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => fetchProjects(1)}
            className="p-2 border border-slate-200 hover:bg-slate-50 text-slate-500 rounded-xl transition cursor-pointer"
            title="Refresh assets data"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* 2. Main Page Container */}
      <div className="flex-1 overflow-y-auto flex flex-col p-8 gap-6 bg-[#F9FAFB]">

        {/* Command bar: filters (left) + platform pending grid (right) */}
        <div className="flex flex-col lg:flex-row bg-white border border-slate-200 rounded-2xl p-4 gap-4 shadow-sm shrink-0">

          {/* Left: Filters */}
          <div className="lg:w-[300px] xl:w-[340px] shrink-0 min-w-0 flex flex-col justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
              <input
                type="text"
                placeholder="Search project, teacher, title..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="border border-slate-200 rounded-xl px-3 py-2 w-full text-xs text-[#023A51] placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#109FC6]/30 focus:border-[#109FC6] transition"
              />
              <select
                value={teacherFilter}
                onChange={(e) => setTeacherFilter(e.target.value)}
                className={`border rounded-xl px-3 py-2 w-full text-xs font-semibold bg-white cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#109FC6]/30 focus:border-[#109FC6] transition ${
                  teacherFilter !== 'all' ? 'border-[#109FC6] text-[#109FC6] bg-[#CCE9F1]/30' : 'border-slate-200 text-[#023A51]'
                }`}
              >
                <option value="all">All Teachers</option>
                {teacherOptions.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-2">
              <SegmentedFilter
                label="Publish"
                value={publishFilter}
                onChange={setPublishFilter}
                title={platformFilter === 'all' ? 'No platform selected: Pending = missing on at least one platform, Published = live on at least one platform' : undefined}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'pending', label: 'Pending' },
                  { value: 'published', label: 'Published' }
                ]}
              />
              <SegmentedFilter
                label="Boost"
                value={boostFilter}
                onChange={setBoostFilter}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'boosted', label: 'Boosted' },
                  { value: 'not_boosted', label: 'Not Boosted' }
                ]}
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {displayedAssets.length} of {allAssets.length} assets
                {platformFilter !== 'all' && (
                  <span className="text-[#109FC6]"> · {PLATFORMS.find(p => p.key === platformFilter)?.label}</span>
                )}
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-[10px] font-bold uppercase tracking-wide text-slate-500 hover:text-[#023A51] hover:bg-slate-50 transition cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Right: 3x2 platform summary grid (Publish Pending + Boost Pending) */}
          <div className="flex-1 min-w-0 lg:border-l lg:border-slate-100 lg:pl-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
            {PLATFORMS.map(p => {
              const { publishPending, boostPending } = platformStats[p.key];
              const isActive = platformFilter === p.key;
              const isDone = publishPending === 0;
              const isBoostActive = isActive && publishFilter === 'all' && boostFilter === 'not_boosted';
              return (
                <div
                  key={p.key}
                  role="button"
                  tabIndex={0}
                  onClick={() => handlePlatformCardClick(p.key)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handlePlatformCardClick(p.key);
                    }
                  }}
                  title={`Show assets pending publish on ${p.label}`}
                  className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border transition cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#109FC6]/40 ${
                    isActive
                      ? 'border-[#109FC6] ring-1 ring-[#109FC6] bg-[#CCE9F1]/40'
                      : isDone
                        ? 'border-emerald-100 bg-emerald-50/50 hover:border-emerald-200'
                        : 'border-slate-200 bg-white hover:border-[#109FC6]/50 hover:bg-[#CCE9F1]/20'
                  }`}
                >
                  <div className="flex flex-col gap-1 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-4 h-4 rounded flex items-center justify-center text-white text-[8px] font-black shrink-0"
                        style={{ backgroundColor: p.color }}
                      >
                        {p.mark}
                      </span>
                      <span className="text-[11px] font-bold text-[#023A51] truncate">{p.label}</span>
                    </div>
                    <div className="flex items-baseline gap-1.5">
                      <span className={`text-xl font-black leading-none ${isDone ? 'text-emerald-600' : 'text-[#023A51]'}`}>
                        {publishPending}
                      </span>
                      <span className={`text-[9px] font-bold uppercase tracking-wide ${isDone ? 'text-emerald-600' : 'text-slate-400'}`}>
                        {isDone ? '✓ All published' : 'To publish'}
                      </span>
                    </div>
                  </div>

                  {p.boostable ? (
                    <button
                      type="button"
                      onClick={(e) => handleBoostBadgeClick(e, p.key)}
                      disabled={boostPending === 0 && !isBoostActive}
                      title={boostPending > 0 ? `Show ${p.label} assets not boosted yet (published or not)` : `Nothing waiting to boost on ${p.label}`}
                      className={`shrink-0 flex items-center gap-1 px-2 py-1 rounded-full border text-[10px] font-bold whitespace-nowrap transition ${
                        isBoostActive
                          ? 'bg-[#109FC6] border-[#109FC6] text-white cursor-pointer'
                          : boostPending > 0
                            ? 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100 cursor-pointer'
                            : 'bg-slate-50 border-slate-200 text-slate-400 cursor-default'
                      }`}
                    >
                      <span aria-hidden="true">⚡</span>
                      {boostPending} to boost
                    </button>
                  ) : (
                    <span className="shrink-0 text-[9px] font-semibold uppercase tracking-wide text-slate-300">
                      No boost
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Supabase load error (live data is never silently replaced by cached data) */}
        {fetchError && (
          <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between gap-3 text-xs text-rose-700 shrink-0">
            <span>
              <span className="font-bold">Couldn&apos;t load projects from Supabase:</span> {fetchError}
              {projects.length > 0 && ' Showing the data that was already loaded.'}
            </span>
            <button
              type="button"
              onClick={() => fetchProjects(1)}
              className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 font-bold uppercase tracking-wide text-[10px] hover:bg-rose-100 transition cursor-pointer shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* Upload Spinner banner */}
        {isUploading && (
          <div className="p-4 bg-[#109FC6]/5 border border-[#109FC6]/20 rounded-xl flex items-center justify-center gap-2.5 text-xs text-[#109FC6] font-bold animate-pulse shrink-0">
            <div className="w-4 h-4 rounded-full border-2 border-[#109FC6] border-t-transparent animate-spin" />
            <span>Uploading content asset file...</span>
          </div>
        )}

        {/* Grid assets view */}
        {isLoading ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 py-20 text-slate-400">
            <div className="w-8 h-8 rounded-full border-4 border-[#109FC6] border-t-transparent animate-spin" />
            <span className="text-xs font-bold uppercase tracking-wider">Loading marketing deliverables...</span>
          </div>
        ) : displayedAssets.length === 0 ? (
          <div className="flex-grow flex flex-col items-center justify-center py-20 px-4 rounded-2xl border border-dashed border-slate-200 bg-white text-slate-400 text-center text-xs shadow-sm">
            <span>No marketing deliverables match the criteria.</span>
            <span className="text-[10px] text-slate-500 mt-1">Make sure you have projects marked as "Published" or "Done" containing deliverables.</span>
          </div>
        ) : (
          <div className="flex items-start gap-3">
            {cardColumns.map((column, colIndex) => (
              <div key={colIndex} className="flex-1 min-w-0 flex flex-col">
                {column.map(asset => (
                  <AssetCard
                    key={`${asset.projectId || 'proj'}-${asset.id}`}
                    req={asset}
                    projectName={asset.projectName}
                    courseName={asset.courseName}
                    teacherName={asset.teacherName}
                    projectStatus={asset.projectStatus}
                    isAdmin={isAdmin}
                    isMarketingView={true}
                    onUploadEdit={openAssetDetails}
                    handleDownloadAssetFile={handleDownloadAssetFile}
                    handleDeleteAssetFile={() => handleDeleteAssetFile(asset.projectId, asset.id)}
                    handleDeleteAssetThumbnail={() => handleDeleteAssetThumbnail(asset.projectId, asset.id)}
                    handleUploadAsset={(_id, file, isThumbnail) => handleUploadAsset(asset.projectId, asset.id, file, isThumbnail)}
                    handleUpdateAssetVideoUrl={(_id, value) => handleUpdateAssetVideoUrl(asset.projectId, asset.id, value)}
                    handleUpdateAssetStaffNote={(_id, value) => handleUpdateAssetStaffNote(asset.projectId, asset.id, value)}
                    handleDeleteAssetRequirement={() => handleDeleteAssetRequirement(asset.projectId, asset.id)}
                    setPublishingModalAssetId={openPublishingModal}
                    pendingPublishCount={countPendingPlatforms(asset)}
                  />
                ))}
              </div>
            ))}
          </div>
        )}

        {/* Load More button */}
        {!isLoading && hasMore && displayedAssets.length > 0 && (
          <div className="flex justify-center mt-6 shrink-0">
            <button
              onClick={() => fetchProjects(page + 1)}
              className="px-6 py-2.5 bg-[#109FC6] hover:bg-[#0d82a2] text-white text-xs font-extrabold uppercase tracking-wider rounded-xl transition shadow-md hover:shadow-lg cursor-pointer flex items-center gap-2 select-none"
            >
              <span>Load More</span>
            </button>
          </div>
        )}

      </div>

      {/* 3. Nested Publishing & Promotion Modal */}
      {publishingTarget && (() => {
        const req = allAssets.find(a => isSameAsset(a, publishingTarget.projectId, publishingTarget.assetId));
        if (!req) return null;
        return (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fade-in">
            <div className="relative w-full max-w-4xl rounded-2xl border border-slate-200 shadow-2xl flex flex-col bg-white overflow-hidden max-h-[90vh]">

              {/* Header (stays fixed while the body scrolls) */}
              <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 bg-white shrink-0">
                <div className="flex flex-col min-w-0">
                  <span className="text-[9px] uppercase font-extrabold tracking-widest text-[#109FC6]">
                    Publishing &amp; Promotion
                  </span>
                  <h3 className="text-base font-black text-[#023A51] truncate mt-0.5">
                    {req.title}
                  </h3>
                  <span className="text-[11px] text-slate-500 font-semibold truncate">
                    {req.projectName}{req.teacherName ? ` · ${req.teacherName}` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={closePublishingModal}
                  aria-label="Close"
                  className="p-1.5 rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-700 transition cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body: one card per platform */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-5 bg-[#F9FAFB] flex flex-col gap-3 scroll-smooth">
                {PLATFORMS.map(p => {
                  const entry = publishingDraft?.[p.key] || {};
                  const adIds = Array.isArray(entry.ad_ids) ? entry.ad_ids : [];
                  const boostChecked = entry.boosted === true || cleanAdIds(adIds).length > 0;
                  return (
                    <section key={p.key} className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col gap-3 shadow-sm">
                      {/* Card header */}
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-white text-[11px] font-black shrink-0"
                            style={{ backgroundColor: p.color }}
                          >
                            {p.mark}
                          </span>
                          <span className="text-sm font-black text-[#023A51]">{p.label}</span>
                          <PlatformStatusPill draft={publishingDraft} platform={p.key} />
                        </div>
                        {p.key === 'facebook' && (
                          <button
                            type="button"
                            disabled={isAutoPublishing}
                            onClick={() => handleAutoPublish(req)}
                            className="px-3 py-1.5 bg-[#109FC6] hover:bg-[#0d82a2] disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-[10px] font-black uppercase rounded-lg transition-colors cursor-pointer flex items-center gap-1 shadow-sm shrink-0"
                          >
                            {isAutoPublishing ? 'Publishing...' : '🚀 Auto-Publish via n8n'}
                          </button>
                        )}
                      </div>

                      {/* URL + Post/Video ID */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <ActionInput
                          label={`${p.label} URL`}
                          value={entry.url}
                          onChange={(v) => updatePublishingDraft(p.key, 'url', v)}
                          placeholder={`Paste ${p.label} URL...`}
                          isUrl
                        />
                        <ActionInput
                          label={`${p.label} ${p.idLabel}`}
                          value={entry.id}
                          onChange={(v) => updatePublishingDraft(p.key, 'id', v)}
                          placeholder={`Enter ${p.idLabel}...`}
                        />
                      </div>

                      {/* Boost + Ad IDs */}
                      {p.boostable && (
                        <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                          <label className="flex items-center gap-2 text-xs text-[#023A51] font-semibold cursor-pointer select-none w-fit">
                            <input
                              type="checkbox"
                              checked={boostChecked}
                              onChange={(e) => toggleDraftBoost(p.key, e.target.checked)}
                              className="w-4 h-4 rounded border-slate-300 text-[#109FC6] focus:ring-[#109FC6] cursor-pointer"
                            />
                            <span>Boosted (Paid Promotion)</span>
                          </label>

                          {boostChecked && (
                            <div className="flex flex-col gap-2 rounded-lg bg-[#CCE9F1]/25 border border-[#CCE9F1] p-3">
                              <span className="text-[10px] font-bold text-[#023A51] uppercase tracking-wider">
                                Ad IDs {cleanAdIds(adIds).length > 0 && `(${cleanAdIds(adIds).length})`}
                              </span>
                              {adIds.length === 0 && (
                                <span className="text-[11px] text-slate-500">No Ad IDs yet. Add one for each boosted ad.</span>
                              )}
                              {adIds.map((adId, index) => (
                                <div key={index} className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white focus-within:border-[#109FC6] focus-within:ring-2 focus-within:ring-[#109FC6]/20 transition">
                                  <input
                                    type="text"
                                    value={adId}
                                    onChange={(e) => updateDraftAdIds(p.key, ids => ids.map((v, i) => (i === index ? e.target.value : v)))}
                                    placeholder="Enter Ad ID..."
                                    aria-label={`${p.label} Ad ID ${index + 1}`}
                                    className="flex-1 min-w-0 bg-transparent px-3 py-2 text-xs text-[#023A51] placeholder-slate-400 focus:outline-none"
                                  />
                                  <CopyButton value={adId} label="Copy Ad ID" />
                                  <button
                                    type="button"
                                    onClick={() => updateDraftAdIds(p.key, ids => ids.filter((_, i) => i !== index))}
                                    title="Remove Ad ID"
                                    aria-label="Remove Ad ID"
                                    className="p-1.5 mr-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={() => updateDraftAdIds(p.key, ids => [...ids, ''])}
                                className="self-start flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-dashed border-[#109FC6]/60 text-[#109FC6] hover:bg-white text-[10px] font-bold uppercase tracking-wide transition cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                Add Ad ID
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>

              {/* Footer (stays fixed while the body scrolls) */}
              <div className="px-6 py-4 border-t border-slate-200 bg-white flex items-center justify-end gap-3 shrink-0">
                {publishingSaveError && (
                  <span role="alert" className="flex-1 min-w-0 text-[11px] font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                    Save failed: {publishingSaveError}
                  </span>
                )}
                <button
                  type="button"
                  onClick={closePublishingModal}
                  disabled={isSavingPublishing}
                  className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-bold uppercase tracking-wider rounded-xl transition cursor-pointer shrink-0 disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSavePublishing}
                  disabled={isSavingPublishing}
                  className="px-4 py-2 bg-[#109FC6] hover:bg-[#0d82a2] disabled:opacity-60 disabled:cursor-wait text-white text-xs font-bold uppercase tracking-wider rounded-xl transition shadow-sm cursor-pointer shrink-0"
                >
                  {isSavingPublishing ? 'Saving...' : 'Save & Close'}
                </button>
              </div>

            </div>
          </div>
        );
      })()}

      {/* 4. Asset Details Modal (Read-Only Mode) */}
      {selectedAssetForDetails && (() => {
        const req = selectedAssetForDetails;
        const isImage = req.type === 'Image';
        const isUploaded = req.status === 'Uploaded' || !!req.url;

        // Calculate pending platforms
        const pendingPublishCount = countPendingPlatforms(req);

        return (
          <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm overflow-y-auto animate-fade-in">
            <div className="relative w-full max-w-lg rounded-2xl border border-slate-200 shadow-2xl flex flex-col bg-white overflow-hidden max-h-[85vh] animate-scale-up">
              
              {/* Header */}
              <div className="flex items-center justify-between p-4 border-b border-slate-200 bg-white shrink-0">
                <div className="flex flex-col">
                  <span className="text-[9px] uppercase font-extrabold tracking-widest text-[#109FC6]">
                    Asset Details
                  </span>
                  {isEditingTitle ? (
                    <div className="flex items-center gap-2 mt-0.5">
                      <input
                        type="text"
                        autoFocus
                        value={editedTitle}
                        disabled={isUpdatingTitle}
                        onChange={(e) => setEditedTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            handleUpdateTitle(editedTitle);
                          } else if (e.key === 'Escape') {
                            setIsEditingTitle(false);
                            setEditedTitle(req.title || '');
                          }
                        }}
                        onBlur={() => handleUpdateTitle(editedTitle)}
                        className="px-2 py-0.5 text-sm font-black text-[#1F2937] border border-[#109FC6] rounded-lg focus:outline-none focus:ring-1 focus:ring-[#109FC6] bg-white max-w-xs w-full"
                      />
                      {isUpdatingTitle && (
                        <div className="w-3.5 h-3.5 rounded-full border-2 border-[#109FC6] border-t-transparent animate-spin shrink-0" />
                      )}
                    </div>
                  ) : (
                    <h3 
                      onClick={() => setIsEditingTitle(true)}
                      className="text-sm font-black text-[#1F2937] truncate max-w-xs mt-0.5 flex items-center gap-1.5 cursor-pointer hover:underline hover:opacity-70 group"
                    >
                      <span>{req.title}</span>
                      <Pencil className="w-3 h-3 text-[#109FC6] group-hover:text-[#0d82a2] transition-colors shrink-0" />
                    </h3>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedAssetForDetails(null)}
                  className="p-1 rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-700 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 overflow-y-auto flex flex-col gap-4">
                
                {/* Specs */}
                {req.specs && (
                  <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    <span>Specs:</span>
                    <span className="text-[#109FC6] font-extrabold">{req.specs}</span>
                  </div>
                )}

                {/* Description / Instructions */}
                {req.description && (
                  <div className="flex flex-col gap-1 w-full bg-slate-50 border border-slate-200 rounded-xl p-3">
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">
                      Instructions
                    </span>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {req.description}
                    </p>
                  </div>
                )}



                {/* Deliverables Section */}
                <div className="flex flex-col gap-4 pt-2 border-t border-slate-100">
                  {isImage ? (
                    req.url ? (
                      <div className="flex flex-col gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl shadow-sm">
                        <img
                          src={req.url}
                          alt={req.title}
                          className="w-full h-48 object-contain rounded-lg border border-slate-200 bg-slate-950 shrink-0"
                        />
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                            <span className="text-[9px] text-emerald-600 font-bold uppercase tracking-wider">
                              Delivered Image
                            </span>
                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                              <a
                                href={req.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#109FC6]/10 hover:bg-[#109FC6]/20 text-[#109FC6] text-[10px] font-bold rounded-lg transition-colors cursor-pointer"
                              >
                                View Image <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-center p-6 border-2 border-dashed border-slate-200 bg-slate-50 text-slate-400 text-xs rounded-xl">
                        No image uploaded yet.
                      </div>
                    )
                  ) : (
                    /* Video Deliverable */
                    <div>
                      {req.url ? (
                        <div className="flex flex-col gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl shadow-sm w-full">
                          <video
                            src={req.url}
                            controls
                            playsInline
                            preload="metadata"
                            poster={req.thumbnailUrl || undefined}
                            onPlay={(e) => pauseAllVideos(e.currentTarget)}
                            className="w-full h-auto max-h-64 rounded-lg border border-slate-200 bg-slate-950 shrink-0"
                          />
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                              <span className="text-[9px] text-emerald-600 font-bold uppercase tracking-wider">
                                Delivered Video
                              </span>
                              <div className="flex items-center gap-2 mt-1 flex-wrap">
                                <a
                                  href={req.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#109FC6]/10 hover:bg-[#109FC6]/20 text-[#109FC6] text-[10px] font-bold rounded-lg transition-colors cursor-pointer"
                                >
                                  View Video <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                                <a
                                  href={req.url}
                                  download
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold rounded-lg transition-colors cursor-pointer"
                                >
                                  Download Video <Download className="w-3 h-3 shrink-0" />
                                </a>
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-center p-6 border-2 border-dashed border-slate-200 bg-slate-50 text-slate-400 text-xs rounded-xl">
                          No video uploaded yet.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Thumbnail (if applicable to video) */}
                  {!isImage && (
                    <div className="flex flex-col gap-1.5 w-full">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        Video Thumbnail
                      </label>
                      {req.thumbnailUrl ? (
                        <div className="flex flex-col gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl shadow-sm w-full">
                          <img
                            src={req.thumbnailUrl}
                            alt={`${req.title} Thumbnail`}
                            className="w-full h-48 object-contain rounded-lg border border-slate-200 bg-slate-950 shrink-0"
                          />
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                              <span className="text-[9px] text-emerald-600 font-bold uppercase tracking-wider">
                                Delivered Thumbnail
                              </span>
                              <div className="flex items-center gap-2 mt-1 flex-wrap">
                                <a
                                  href={req.thumbnailUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#109FC6]/10 hover:bg-[#109FC6]/20 text-[#109FC6] text-[10px] font-bold rounded-lg transition-colors cursor-pointer"
                                >
                                  View Thumbnail <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                                <a
                                  href={req.thumbnailUrl}
                                  download
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold rounded-lg transition-colors cursor-pointer"
                                >
                                  Download Thumbnail <Download className="w-3 h-3 shrink-0" />
                                </a>
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-center p-6 border-2 border-dashed border-slate-200 bg-slate-50 text-slate-400 text-xs rounded-xl w-full">
                          No thumbnail uploaded yet.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Staff Notes (Read Only Box) */}
                  <div className="flex flex-col gap-1.5 w-full">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Staff Delivery Notes / Description
                    </label>
                    <div className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 max-h-[220px] overflow-y-auto">
                      <textarea
                        readOnly
                        rows={6}
                        value={req.staff_note || ''}
                        placeholder="No delivery notes provided."
                        className="w-full bg-transparent border-0 p-0 text-xs text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-0 resize-none h-auto min-h-[150px]"
                      />
                    </div>
                  </div>

                </div>

              </div>

              {/* Footer */}
              <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-center w-full shrink-0">
                {isUploaded && (
                  <button
                    type="button"
                    onClick={() => {
                      openPublishingModal(req);
                    }}
                    className="px-4 py-2 bg-[#109FC6] hover:bg-[#0d82a2] text-white text-xs font-bold uppercase tracking-wider rounded-xl transition shadow-sm cursor-pointer flex items-center gap-1.5"
                  >
                    <span>📢 Manage Publishing</span>
                    {pendingPublishCount > 0 ? (
                      <span className="ml-1 bg-orange-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded-full">
                        {pendingPublishCount} Pending
                      </span>
                    ) : (
                      <span className="ml-1 bg-emerald-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded-full">
                        All Published
                      </span>
                    )}
                  </button>
                )}
              </div>

            </div>
          </div>
        );
      })()}

    </div>
  );
}
