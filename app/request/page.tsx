"use client";

import { searchGautengAddresses, splitAddressSearch } from "@/lib/gauteng-address-search";
import DropOffAddress from "./drop-off-address";
import { fairPriceGuidanceEnabled } from "@/lib/fairprice-visibility";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { recordWebsiteVisit } from "@/lib/website-visit";
import { ArrowLeft, ArrowRight, Camera, Check, MapPin, Paperclip } from "lucide-react";
import { businessWorkspaceEnabled } from "@/lib/business-workspace";
import { prepareCameraPhoto } from "@/lib/prepare-camera-photo";
import { createClient } from "@/lib/supabase/client";
import JobRequirements from "@/components/job-requirements";
import LiveJobSearch from "./live-job-search";
import FairPriceGuidance from "../fairprice-guidance";

import { RUBBLE_REMOVAL, SMALL_MOVES, transportServices } from "@/lib/transport-services";

const categories = ["Plumbing", "Electrical", "Painting & Decorating", "Carpentry", "Building & Renovations", "Gardening & Outdoor", "Cleaning", "Appliance Repairs", "Roofing & Gutters", "Locks & Security", "Furniture Assembly", "General Home Repairs", "Other Home Services"];
type BusinessSite = {
  id: string;
  label: string;
  street_address: string;
  suburb: string | null;
  city: string;
  latitude: number;
  longitude: number;
};


const steps = ["The job", "Location", "Review"];
const photoAccept = ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp";
const requiredPhotoMessage = "Add at least one clear photo showing what needs to be done.";

type PendingRequest = {
  id: string;
  customerId: string;
  photos: File[];
  paths: string[];
};

export default function NewRequestPage() {
  const [step, setStep] = useState(0);
  const [siteType, setSiteType] = useState<"home" | "business">("home");
  const [business, setBusiness] = useState<{ id: string; name: string } | null>(null);
  const [businessSites, setBusinessSites] = useState<BusinessSite[]>([]);
  const [useBusiness, setUseBusiness] = useState(false);
  const [selectedSiteId, setSelectedSiteId] = useState("");
  const [saveSiteAs, setSaveSiteAs] = useState("");
  const businessId = businessWorkspaceEnabled && siteType === "business" && useBusiness ? business?.id : undefined;
  const [crewSize, setCrewSize] = useState("1");
  const [additionalSkills, setAdditionalSkills] = useState<string[]>([]);
  const [privateSiteNotes, setPrivateSiteNotes] = useState("");
  const serviceDetails = { site_type: siteType, crew_size: Number(crewSize), additional_skills: additionalSkills };
  const validCrewSize = /^[1-9]\d*$/.test(crewSize) && Number(crewSize) <= 2147483647;
  const [activeTransportServices, setActiveTransportServices] = useState<string[]>([]);
  const [service, setService] = useState("Plumbing");
  const [dropOffArea, setDropOffArea] = useState("");
  const [dropOffAddress, setDropOffAddress] = useState("");
  const smallMove = service === SMALL_MOVES;
  const rubbleRemoval = service === RUBBLE_REMOVAL;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const jobDescription = smallMove && dropOffArea.trim()
    ? `Drop-off area: ${dropOffArea.trim()}

${description.trim()}`
    : description.trim();
  const publicDropOffArea = dropOffArea.trim();
  const privateDropOff = smallMove && dropOffAddress.trim() ? `Drop-off address: ${dropOffAddress.trim()}` : "";
  const privateNotesLimit = 500 - (privateDropOff.length ? privateDropOff.length + 2 : 0);
  const bookingNotes = [privateDropOff, privateSiteNotes.trim()].filter(Boolean).join("\n\n");
  const descriptionLimit = smallMove ? 1100 : 1200;
  const [urgency, setUrgency] = useState("standard");
  const [paymentMethod, setPaymentMethod] = useState<"platform" | "direct_eft">("platform");
  const [suburb, setSuburb] = useState("");
  const [city, setCity] = useState("Johannesburg");
  const [addressWithoutNumber, setAddressWithoutNumber] = useState("");
  const [houseNumber, setHouseNumber] = useState("");
  const address = [houseNumber.trim(), addressWithoutNumber].filter(Boolean).join(" ");
  const [addressQuery, setAddressQuery] = useState("");
  const [addressSuggestions, setAddressSuggestions] = useState<Array<{ label: string; addressWithoutNumber: string; houseNumber: string; suburb: string; city: string; latitude: number; longitude: number }>>([]);
  const [addressLookupFailed, setAddressLookupFailed] = useState(false);
  const [addressRetry, setAddressRetry] = useState(0);
  const [manualAddress, setManualAddress] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [addressSearching, setAddressSearching] = useState(false);
  const [addressSelected, setAddressSelected] = useState(false);
  const [jobLatitude, setJobLatitude] = useState<number | null>(null);
  const [jobLongitude, setJobLongitude] = useState<number | null>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const pendingRequest = useRef<PendingRequest | null>(null);
  const submitting = useRef(false);
  const [savedJobId, setSavedJobId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let ignore = false;

    async function loadTransportServices() {
      const { data } = await createClient().from("service_categories")
        .select("name").in("name", transportServices).eq("active", true);
      if (!ignore && data) {
        setActiveTransportServices(transportServices.filter(name => data.some(row => row.name === name)));
      }
    }

    void loadTransportServices();
    return () => { ignore = true; };
  }, []);

  useEffect(() => {
    if (!businessWorkspaceEnabled) return;
    let active = true;
    async function loadBusiness() {
      const fromWorkspace = new URLSearchParams(window.location.search).get("business") === "1";
      if (fromWorkspace) setSiteType("business");
      const supabase = createClient();
      const { data } = await supabase.from("customer_businesses").select("id, name").maybeSingle();
      if (!data || !active) return;
      setBusiness(data);
      if (fromWorkspace) setUseBusiness(true);
      const { data: sites } = await supabase.from("customer_business_sites")
        .select("id, label, street_address, suburb, city, latitude, longitude")
        .eq("business_id", data.id).order("label");
      if (active && sites) setBusinessSites(sites as BusinessSite[]);
    }
    void loadBusiness();
    return () => { active = false; };
  }, []);

  function chooseBusinessSite(id: string) {
    const site = businessSites.find(item => item.id === id);
    setSelectedSiteId(id);
    setAddressSearching(false);
    setAddressSuggestions([]);
    setManualAddress(false);
    setHouseNumber("");
    setAddressWithoutNumber(site?.street_address ?? "");
    setAddressQuery(site?.street_address ?? "");
    setSuburb(site?.suburb ?? "");
    setCity(site?.city ?? "");
    setJobLatitude(site?.latitude ?? null);
    setJobLongitude(site?.longitude ?? null);
    setAddressSelected(Boolean(site));
    setSaveSiteAs("");
  }

  useEffect(() => {
    if (addressQuery.trim().length < 3 || addressSelected || manualAddress) { setAddressSuggestions([]); return; }
    const controller = new AbortController();
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(async () => {
      setAddressSearching(true);
      setAddressLookupFailed(false);
      deadline = setTimeout(() => {
        setAddressLookupFailed(true);
        setAddressSearching(false);
        controller.abort();
      }, 8000);
      try {
        const results = await searchGautengAddresses(addressQuery, controller.signal);
        if (!controller.signal.aborted) setAddressSuggestions(results);
      } catch {
        if (!controller.signal.aborted) {
          setAddressSuggestions([]);
          setAddressLookupFailed(true);
        }
      } finally {
        clearTimeout(deadline);
        if (!controller.signal.aborted) setAddressSearching(false);
      }
    }, 450);
    return () => { clearTimeout(timer); clearTimeout(deadline); controller.abort(); };
  }, [addressQuery, addressSelected, addressRetry, manualAddress]);

  function enterAddressManually() {
    const { number, streetQuery } = splitAddressSearch(addressQuery);
    setHouseNumber(number);
    setAddressWithoutNumber(streetQuery);
    setSuburb("");
    setCity("");
    setJobLatitude(null);
    setJobLongitude(null);
    setAddressSearching(false);
    setLocationError("");
    setManualAddress(true);
  }

  function locateManualAddress() {
    setLocationError("");
    if (!navigator.geolocation) {
      setLocationError("Location access is unavailable on this device. Try address search again.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setLocating(false);
      if (coords.latitude < -27.5 || coords.latitude > -25 || coords.longitude < 27 || coords.longitude > 29.5) {
        setLocationError("Your current location is outside the search area. Use address search for a Gauteng job.");
        return;
      }
      setJobLatitude(coords.latitude);
      setJobLongitude(coords.longitude);
    }, () => {
      setLocating(false);
      setLocationError("Your location could not be obtained. Allow location access and try again.");
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
  }

  const locationReady = addressSelected || (manualAddress && jobLatitude !== null && jobLongitude !== null);

  function serviceOption(item: string) {
    return <button type="button" key={item} aria-pressed={service === item}
      className={service === item ? "category-pill selected" : "category-pill"}
      onClick={() => {
        setService(item);
        setAdditionalSkills(current => transportServices.includes(item) ? [] : current.filter(skill => skill !== item));
      }}>{item}</button>;
  }

  const canContinue = useMemo(() => {
    if (step === 0) return title.trim().length >= 5 && description.trim().length >= 20 && jobDescription.length <= 1200 && (!smallMove || (publicDropOffArea.length >= 2 && dropOffAddress.trim().length >= 5)) && validCrewSize;
    if (step === 1) return suburb.trim().length > 1 && city.trim().length > 1 && address.trim().length > 4 && locationReady && bookingNotes.length <= 500;
    return true;
  }, [step, title, description, jobDescription, smallMove, publicDropOffArea, dropOffAddress, bookingNotes, suburb, city, address, locationReady, validCrewSize]);

  function next() {
    if (!canContinue) {
      if (step === 0 && smallMove && (publicDropOffArea.length < 2 || dropOffAddress.trim().length < 5)) {
        setError("Select or enter the drop-off address and suburb.");
        return;
      }
      if (step === 1 && bookingNotes.length > 500) {
        setError("Shorten your private access instructions before continuing.");
        return;
      }
      if (step === 0 && jobDescription.length > 1200) {
        setError("Shorten the job description before continuing.");
        return;
      }
      setError(step === 0 ? (validCrewSize ? "Add a job title and a description of at least 20 characters." : "Enter a whole crew size of at least one.") : "Select an address suggestion, or enter the address and confirm the job location.");
      return;
    }
    if (step === 0 && photos.length === 0) {
      setError(requiredPhotoMessage);
      return;
    }
    setError("");
    setStep((current) => Math.min(2, current + 1));
  }

  function handlePhotos(selected: File[]) {
    if (!selected.length) return;
    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (photos.length + selected.length > 4) {
      setError("Please choose no more than 4 photos.");
      return;
    }
    const invalidType = selected.find((file) => !file.size || !allowedTypes.includes(file.type));
    if (invalidType) {
      setError("Please choose JPG, PNG or WebP image files only.");
      return;
    }
    const oversized = selected.find((file) => file.size > 10 * 1024 * 1024);
    if (oversized) {
      setError("Each photo must be 10 MB or smaller.");
      return;
    }
    setError("");
    setPhotos((current) => [...current, ...selected]);
  }

  async function handleCameraPhoto(file: File) {
    setPreparingPhoto(true);
    setError("");
    try {
      handlePhotos([await prepareCameraPhoto(file)]);
    } catch {
      setError("We couldn’t prepare that camera photo. Take it again or choose a JPG, PNG or WebP from your device.");
    } finally {
      setPreparingPhoto(false);
    }
  }

  async function submitRequest() {
    if (submitting.current || preparingPhoto) return;
    if (photos.length === 0) {
      setStep(0);
      setError(requiredPhotoMessage);
      return;
    }
    submitting.current = true;
    setSaving(true);
    setError("");
    try {
      const supabase = createClient();
      function showPostedRequest(jobId: string) {
        setSavedJobId(jobId);
        void recordWebsiteVisit().then(async (websiteVisitId) => {
          if (websiteVisitId) {
            await supabase.rpc("attribute_website_job", { p_job_id: jobId, p_visit_id: websiteVisitId });
          }
        }).catch(() => {});
      }
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) {
        setError("Please sign in as a customer before submitting a job request.");
        return;
      }

      const pending = pendingRequest.current?.customerId === user.id ? pendingRequest.current : {
        id: crypto.randomUUID(), customerId: user.id, photos: [], paths: [],
      };
      pendingRequest.current = pending;
      if (pending.paths.length) {
        const { data: posted, error: lookupError } = await supabase.from("jobs")
          .select("id, title, suburb, city, service_categories(name)")
          .eq("id", pending.id).eq("customer_id", user.id).maybeSingle();
        if (lookupError) {
          setError("We couldn’t check your last submission. Please try again.");
          return;
        }
        if (posted) {
          setTitle(posted.title);
          setSuburb(posted.suburb ?? "");
          setCity(posted.city);
          const category = Array.isArray(posted.service_categories) ? posted.service_categories[0] : posted.service_categories;
          if (category) setService(category.name);
          showPostedRequest(posted.id);
          return;
        }
      }

      const { data: category, error: categoryError } = await supabase
        .from("service_categories")
        .select("id")
        .eq("name", service)
        .eq("active", true)
        .single();
      if (categoryError || !category) {
        setError("We couldn't find that service category. Please try again in a moment.");
        return;
      }

      const bucket = supabase.storage.from("job-photos");
      if (!pending.paths.length || pending.photos !== photos) {
        if (pending.paths.length) await bucket.remove(pending.paths).catch(() => {});
        pending.paths = [];
        const paths: string[] = [];
        try {
          for (const file of photos) {
            const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
            const path = `${pending.id}/${user.id}/${crypto.randomUUID()}.${extension}`;
            paths.push(path);
            const { error: uploadError } = await bucket.upload(path, file, { contentType: file.type, upsert: false });
            if (uploadError) throw uploadError;
          }
        } catch {
          await bucket.remove(paths).catch(() => {});
          setError("We couldn’t upload your photos. Please try again or go back to choose different photos.");
          return;
        }
        pending.photos = photos;
        pending.paths = paths;
      }

      const { data: jobId, error: insertError } = await supabase.rpc("post_customer_job_with_photos", {
        p_job_id: pending.id,
        p_photo_paths: pending.paths,
        p_job: {
          service_category_id: category.id,
          title: title.trim(),
          description: jobDescription,
          suburb: suburb.trim(),
          city: city.trim(),
          street_address: address.trim(),
          ...serviceDetails,
          private_site_notes: bookingNotes || null,
          ...(businessId ? {
            customer_business_id: businessId,
            save_business_site_as: saveSiteAs.trim() || null
          } : {}),
          latitude: jobLatitude,
          longitude: jobLongitude,
          urgency,
          payment_method: paymentMethod,
        },
      });
      if (insertError || !jobId) {
        if (insertError?.message === "job_request_photos_required") {
          await bucket.remove(pending.paths).catch(() => {});
          pending.paths = [];
          setError("We couldn’t confirm your photos. Please try submitting again.");
          return;
        }
        setError(insertError?.message.includes("row-level security")
          ? "Your account does not have permission to submit this request. Please make sure you are signed in with a customer account."
          : "We couldn't save your request. Please try again.");
        return;
      }

      showPostedRequest(jobId);
    } catch {
      setError("Something went wrong while saving your request. Please try again.");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return <main className="request-page modern-request">
    <header className="request-nav"><div className="container request-nav-inner"><Link className="brand" href="/"><span className="brand-mark" aria-hidden="true" /><span className="brand-name">Handyman <span className="brand-accent">On The Go</span><sup>™</sup></span></Link><Link href="/" className="back-link"><ArrowLeft size={15}/> Back to home</Link></div></header>
    <div className="container request-shell">
      {!savedJobId && <div className="request-heading"><h1>Post a job</h1><p>Share a few details so nearby professionals can understand the job and make you an offer.</p></div>}
      {!savedJobId && <div className="progress-track">{steps.map((label, index) => <div className={index <= step ? "progress-step active" : "progress-step"} key={label}><span>{index < step ? <Check size={14}/> : index + 1}</span><small>{label}</small></div>)}</div>}
      {savedJobId ? <LiveJobSearch jobId={savedJobId} title={title} location={[suburb, city].filter(Boolean).join(", ")} transport={smallMove || rubbleRemoval} /> :
      <section className="request-card">
        {step === 0 && <div className="form-step"><h2>What kind of help do you need?</h2><p className="form-hint">Choose the closest service and describe the work.</p>
          <label className="field-label" htmlFor="site-type">Where is the work?</label>
          <select id="site-type" className="choice-select" value={siteType}
            onChange={event => {
              setSiteType(event.target.value === "business" ? "business" : "home");
              if (selectedSiteId) chooseBusinessSite("");
            }}>
            <option value="home">Home</option>
            <option value="business">Business</option>
          </select>
          {siteType === "business" && business && <label className="field-label">
            <input type="checkbox" checked={useBusiness} onChange={event => {
              setUseBusiness(event.target.checked);
              if (!event.target.checked && selectedSiteId) chooseBusinessSite("");
            }} /> Book through {business.name}
          </label>}
          <span className="field-label" id="main-service-label">Main service</span>
          <div className="category-pills" role="group" aria-labelledby="main-service-label">
            {categories.map(serviceOption)}
          </div>
          {activeTransportServices.length > 0 && <>
            <span className="field-label" id="transport-service-label">Moving &amp; rubble removal</span>
            <div className="category-pills" role="group" aria-labelledby="transport-service-label">
              {activeTransportServices.map(serviceOption)}
            </div>
          </>}
          <label className="field-label" htmlFor="crew-size">How many handymen do you need?</label>
          <input id="crew-size" type="number" min="1" step="1" value={crewSize}
            onChange={event => setCrewSize(event.target.value)} />
          <p className="form-hint">For a crew, the lead handyman can quote for the whole job.</p>
          {!rubbleRemoval && !smallMove && <details>
            <summary>Additional skills needed (optional)</summary>
            <div className="category-pills" role="group" aria-label="Additional skills">
              {categories.filter(item => item !== service).map(item => <button key={item} type="button"
                aria-pressed={additionalSkills.includes(item)}
                className={additionalSkills.includes(item) ? "category-pill selected" : "category-pill"}
                onClick={() => setAdditionalSkills(current => current.includes(item)
                  ? current.filter(skill => skill !== item) : [...current, item])}>{item}</button>)}
            </div>
          </details>}
          <label className="field-label" htmlFor="job-title">Give your job a short title</label><input id="job-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={
            rubbleRemoval ? "e.g. Remove a pick-up load of building rubble"
              : smallMove ? "e.g. Move a sofa and four boxes"
              : service === "Plumbing" ? "e.g. Leaking kitchen tap"
              : "Summarise the job in a few words"
          } maxLength={90}/>
          {smallMove && <DropOffAddress area={dropOffArea} address={dropOffAddress}
            onChange={(nextArea, nextAddress) => {
              setDropOffArea(nextArea);
              setDropOffAddress(nextAddress);
            }} />}
          <label className="field-label" htmlFor="description">Describe what needs to be done</label>
          {rubbleRemoval && <p id="transport-description-hint" className="form-hint">
            Include the waste type, estimated load size, and whether you need loading help. Ask for disposal to be included in the quote. Use lawful disposal sites. Hazardous materials, including asbestos, are excluded.
          </p>}
          {smallMove && <p id="transport-description-hint" className="form-hint">
            Include the move date, large items, stairs or lift access, and loading help needed. Only the booked provider sees the exact drop-off address.
          </p>}
          <textarea id="description" value={description} onChange={event => setDescription(event.target.value)}
            aria-describedby={rubbleRemoval || smallMove ? "transport-description-hint" : undefined}
            placeholder="Include the details a provider needs to quote." rows={5} maxLength={descriptionLimit} />
          <div className="field-meta">{description.length}/{descriptionLimit} characters</div>
          <label className="field-label">How urgent is it?</label><div className="urgency-options">{[["standard","Standard","Schedule at a suitable time"],["urgent","Urgent","As soon as possible"],["emergency","Emergency","Needs immediate attention"]].map(([value,label,detail])=><button type="button" key={value} onClick={() => setUrgency(value)} className={urgency === value ? "urgency-option selected" : "urgency-option"}><b>{label}</b><small>{detail}</small></button>)}</div>
          <p className="field-label" id="job-photos-label">Job photos (required)</p>
          <p className="form-hint" id="job-photos-hint">{requiredPhotoMessage}</p>
          <div role="group" aria-labelledby="job-photos-label" aria-describedby="job-photos-hint">
            <label className="upload-box" htmlFor="photos">
              <Paperclip size={18}/><span>Choose photos from your device</span>
              <small>JPG, PNG or WebP · Up to 4 photos · 10 MB maximum each</small>
            </label>
            <input className="visually-hidden" id="photos" type="file" accept={photoAccept} multiple disabled={preparingPhoto} onChange={(event) => {
              handlePhotos(Array.from(event.currentTarget.files ?? []));
              event.currentTarget.value = "";
            }}/>
            <label className="upload-box" htmlFor="camera-photo">
              <Camera size={18}/><span>Open camera</span>
            </label>
            <input className="visually-hidden" id="camera-photo" type="file" accept="image/*" capture="environment" disabled={preparingPhoto || photos.length >= 4} onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void handleCameraPhoto(file);
            }}/>
            {preparingPhoto && <p className="form-hint" role="status">Preparing camera photo…</p>}
            {photos.length > 0 && <ul className="file-list">
              {photos.map((file, index) => <li key={index}>
                <span>{file.name}</span>{" "}
                <button className="btn btn-secondary" type="button" disabled={preparingPhoto} aria-label={`Remove photo ${index + 1}: ${file.name}`} onClick={() => {
                  setPhotos((current) => current.filter((_, photoIndex) => photoIndex !== index));
                  setError("");
                }}>Remove</button>
              </li>)}
            </ul>}
          </div>
        </div>}
        {step === 1 && <div className="form-step"><h2>{smallMove || rubbleRemoval ? "Where is the pickup?" : "Where is the job?"}</h2><p className="form-hint">{smallMove || rubbleRemoval ? "Enter the collection address." : "Enter the location where the work is needed."}</p>
          <div className="location-note"><MapPin size={19}/><span><b>Gauteng launch area</b><small>{manualAddress ? "Enter the full address and confirm the job location." : "Select an address, then check or add the building number."}</small></span></div>
          {businessId && businessSites.length > 0 && <div>
            <label className="field-label" htmlFor="saved-business-site">Saved site</label>
            <select id="saved-business-site" className="choice-select" value={selectedSiteId} disabled={locating}
              onChange={event => chooseBusinessSite(event.target.value)}>
              <option value="">Search for a new address</option>
              {businessSites.map(site => <option key={site.id} value={site.id}>{site.label}</option>)}
            </select>
          </div>}
          {!manualAddress && <>
          <label className="field-label" htmlFor="address-search">Search for the job address</label>
          <input id="address-search" value={addressSelected ? address : addressQuery} onChange={(e) => { setAddressQuery(e.target.value); setSelectedSiteId(""); setAddressSelected(false); setAddressWithoutNumber(""); setHouseNumber(""); setAddressSearching(false); setJobLatitude(null); setJobLongitude(null); setAddressSuggestions([]); }} placeholder="Start typing a street, suburb or building..." autoComplete="off"/>
          {addressSearching && <p className="form-hint">Searching addresses…</p>}
          {addressSuggestions.length > 0 && <div className="address-suggestions" role="listbox" aria-label="Address suggestions">{addressSuggestions.map((item, index) => <button type="button" className="address-suggestion" key={`${item.label}-${index}`} onClick={() => { setAddressWithoutNumber(item.addressWithoutNumber); setHouseNumber(item.houseNumber); setAddressQuery(item.label); setSuburb(item.suburb || suburb); setCity(item.city || city); setJobLatitude(Number.isFinite(item.latitude) ? item.latitude : null); setJobLongitude(Number.isFinite(item.longitude) ? item.longitude : null); setAddressSelected(true); setAddressSuggestions([]); }}><MapPin size={16}/><span>{item.label}</span></button>)}</div>}
          {addressSelected && !selectedSiteId && <div>
            <label className="field-label" htmlFor="house-number">House or building number (if applicable)</label>
            <input id="house-number" value={houseNumber} maxLength={30} placeholder="e.g. 24A"
              onChange={event => setHouseNumber(event.target.value)} />
            <p className="privacy-note">Address to save: {address}</p>
          </div>}
          {!addressSelected && addressLookupFailed && <p className="form-hint" role="status">Address search is temporarily unavailable.</p>}
          {!addressSelected && !addressLookupFailed && addressQuery.trim().length >= 3 && !addressSearching && addressSuggestions.length === 0 && <p className="form-hint">No suggestions found. Try a street and suburb.</p>}
          {!addressSelected && <div className="button-row">
            {addressLookupFailed && <button type="button" className="btn btn-outline-dark" onClick={() => setAddressRetry(value => value + 1)}>Retry search</button>}
            <button type="button" className="btn btn-outline-dark" onClick={enterAddressManually}>Enter address manually</button>
          </div>}
          </>}
          {manualAddress && <>
            <label className="field-label" htmlFor="manual-street">Street or building name</label>
            <input id="manual-street" value={addressWithoutNumber} onChange={event => setAddressWithoutNumber(event.target.value)} />
            <label className="field-label" htmlFor="manual-number">House or building number (if applicable)</label>
            <input id="manual-number" value={houseNumber} maxLength={30} onChange={event => setHouseNumber(event.target.value)} />
          </>}
          <div className="selected-location-fields">
            <label className="field-label" htmlFor="suburb">Suburb or area</label><input id="suburb" value={suburb} readOnly={!manualAddress} onChange={event => setSuburb(event.target.value)} />
            <label className="field-label" htmlFor="city">City or town</label><input id="city" value={city} readOnly={!manualAddress} onChange={event => setCity(event.target.value)} />
          </div>
          {manualAddress && <>
            <p className="form-hint">Use your current location only if you are at the job address. We use it to find nearby handymen.</p>
            {jobLatitude !== null && <p className="success-note" role="status">Job location captured.</p>}
            {locationError && <p className="form-error" role="alert">{locationError}</p>}
            <div className="button-row">
              <button type="button" className="btn btn-navy" disabled={locating} onClick={locateManualAddress}>{locating ? "Getting location…" : "Use my current location"}</button>
              <button type="button" className="btn btn-outline-dark" disabled={locating} onClick={() => {
                setAddressQuery(address);
                setManualAddress(false);
                setAddressLookupFailed(false);
                setJobLatitude(null);
                setJobLongitude(null);
              }}>Back to address search</button>
            </div>
          </>}
          {fairPriceGuidanceEnabled && locationReady && <FairPriceGuidance key={JSON.stringify([service, city, suburb, urgency])} service={service} city={city} suburb={suburb} urgency={urgency} province="Gauteng" />}
          {businessId && locationReady && !selectedSiteId && jobLatitude !== null && jobLongitude !== null && <div>
            <label className="field-label" htmlFor="save-site-as">Save this site as (optional)</label>
            <input id="save-site-as" maxLength={80} value={saveSiteAs} placeholder="e.g. Sandton branch"
              onChange={event => setSaveSiteAs(event.target.value)} />
            <p className="form-hint">Using an existing site name updates that saved address.</p>
          </div>}
          <label className="field-label" htmlFor="site-notes">Private access instructions (optional)</label>
          <textarea id="site-notes" rows={2} maxLength={privateNotesLimit} value={privateSiteNotes}
            onChange={event => setPrivateSiteNotes(event.target.value)}
            placeholder="e.g. Receiving entrance, after-hours access or on-site contact" />
          <p className="form-hint">Only the selected handyman can see these instructions after you accept an offer.</p>
          <div className="privacy-note">Your exact address is private. The app saves map coordinates separately so it can calculate which handymen are within range.</div>
        </div>}
        {step === 2 && <div className="form-step"><h2>Review your request.</h2><p className="form-hint">Check the details before saving your request.</p>
          {fairPriceGuidanceEnabled && <FairPriceGuidance key={JSON.stringify([service, city, suburb, urgency])} service={service} city={city} suburb={suburb} urgency={urgency} province="Gauteng" />}
          <div className="review-summary"><div className="review-row"><small>SERVICE</small><b>{service}</b></div><div className="review-row"><small>JOB</small><b>{title}</b><p style={{ whiteSpace: "pre-wrap" }}>{jobDescription}</p></div><div className="review-row"><small>URGENCY</small><b className="capitalize">{urgency}</b></div><div className="review-row"><small>LOCATION</small><b>{suburb}, {city}</b><p>{address}</p></div><div className="review-row"><small>PHOTOS</small><b>{photos.length ? photos.map((file) => file.name).join(", ") : "No photos added"}</b></div></div>
          <JobRequirements job={serviceDetails} />
          {businessId && <p className="form-hint">Booking for <strong>{business?.name}</strong></p>}
          {bookingNotes && <div className="review-row"><small>PRIVATE BOOKING DETAILS</small><p style={{ whiteSpace: "pre-wrap" }}>{bookingNotes}</p></div>}
          <div className="payment-choice">
            <h3>How would you like to pay?</h3>
            <p className="form-hint">Choose your payment method now. Handymen will see your choice before they make an offer.</p>
            <div className="urgency-options">
              <button type="button" onClick={() => setPaymentMethod("platform")} className={paymentMethod === "platform" ? "urgency-option selected" : "urgency-option"}>
                <b>Platform Payment (Paystack)</b><small>Pay securely through Handyman on the Go.</small>
              </button>
              <button type="button" onClick={() => setPaymentMethod("direct_eft")} className={paymentMethod === "direct_eft" ? "urgency-option selected" : "urgency-option"}>
                <b>Direct payment</b><small>Pay the handyman directly in cash or by EFT.</small>
              </button>
            </div>
          </div>
          <div className="privacy-note">Your selected payment method will be saved with this request and shown to matching handymen before they make an offer. You can review offers before accepting one.</div>
        </div>}
        {error && <div className="form-error" role="alert">{error}{error.startsWith("Please sign in") && <> <Link href="/login">Sign in here</Link>.</>}</div>}
        <div className="form-actions">{step > 0 && <button className="btn btn-outline-dark" type="button" disabled={saving} onClick={() => {setError("");setStep((current) => current - 1);}}>Back</button>}{step < 2 ? <button className="btn btn-orange" type="button" disabled={preparingPhoto} onClick={next}>Continue <ArrowRight size={16}/></button> : <button className="btn btn-orange" type="button" disabled={saving} onClick={submitRequest}>{saving ? "Posting request…" : "Submit job request"} <Check size={16}/></button>}</div>
      </section>}
    </div>
  </main>;
}
