"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import {
  Calendar, UserCheck, User as UserIcon, CheckCircle2, AlertCircle,
  FileText, Clock, ShieldCheck, Info, School, MapPin, Lock, Camera,
  Eye, EyeOff, KeyRound, Plus, Trash2, BookOpen, Loader2, ChevronLeft, ChevronRight, Edit,
} from "lucide-react";
import { User, Absence, Seance, EmploiDuTemps, Classe, GroupeTP } from "@/types/schema";
import { fetchLiveTimetable, TIME_SLOTS, DAYS, SeanceView } from "@/lib/timetableService";
import { SupabaseService, cleanEtablissementTag } from "@/lib/supabaseDb";
import { uploadAvatar } from "@/lib/uploadService";
import { TimetableLoadingSkeleton, TableLoadingSkeleton } from "@/components/LoadingStates";

export type EnseignantTab = "seances" | "absences" | "notes" | "profile";

const DAY_NAME_TO_JS: Record<string, number> = {
  Lundi: 1,
  Mardi: 2,
  Mercredi: 3,
  Jeudi: 4,
  Vendredi: 5,
  Samedi: 6,
};

const JS_TO_DAY_NAME: Record<number, string> = {
  1: "Lundi",
  2: "Mardi",
  3: "Mercredi",
  4: "Jeudi",
  5: "Vendredi",
  6: "Samedi",
};

const FRENCH_MONTHS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

function getAcademicYearBounds(refDate = new Date()) {
  const year = refDate.getFullYear();
  const month = refDate.getMonth(); // 0 = Jan, 8 = Sept
  const startYear = month >= 8 ? year : year - 1;
  const endYear = startYear + 1;
  return {
    startYear,
    endYear,
    label: `${startYear} - ${endYear}`,
    minDate: `${startYear}-09-01`,
    maxDate: `${endYear}-06-01`,
  };
}

function toIsoDateLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getWeekdayNameFromIso(isoDate: string): string | null {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  const localDate = new Date(parts[0], parts[1] - 1, parts[2]);
  return JS_TO_DAY_NAME[localDate.getDay()] || null;
}

function formatFrenchDateLabel(isoDate: string): string {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return isoDate;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  const dayName = JS_TO_DAY_NAME[d.getDay()] || "";
  const dd = String(d.getDate()).padStart(2, "0");
  const monthName = FRENCH_MONTHS[d.getMonth()] || "";
  return `${dayName} ${dd} ${monthName} ${d.getFullYear()}`;
}

function formatTimeSlotArrow(heureDebut?: string, heureFin?: string, fallbackSlot?: string): string {
  if (heureDebut && heureFin) {
    const d = heureDebut.slice(0, 5).replace(":", "h");
    const f = heureFin.slice(0, 5).replace(":", "h");
    return `${d} -> ${f}`;
  }
  if (fallbackSlot) {
    const parts = fallbackSlot.trim().split(/\s+/);
    if (parts.length === 2) {
      return `${parts[0].toLowerCase()} -> ${parts[1].toLowerCase()}`;
    }
    return fallbackSlot;
  }
  return "";
}

function generateValidSessionDates(startYear: number, endYear: number, allowedDayNames: string[]): string[] {
  const allowedJsDays = new Set(
    allowedDayNames.map((d) => DAY_NAME_TO_JS[d]).filter((n): n is number => typeof n === "number")
  );
  if (allowedJsDays.size === 0) return [];

  const dates: string[] = [];
  const cursor = new Date(startYear, 8, 1); // 1 Septembre
  const end = new Date(endYear, 5, 1); // 1 Juin
  while (cursor <= end) {
    if (allowedJsDays.has(cursor.getDay())) {
      dates.push(toIsoDateLocal(cursor));
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

function pickDefaultValidDate(validDates: string[]): string {
  if (validDates.length === 0) return "";
  const todayIso = toIsoDateLocal(new Date());
  // Pick the most recent valid date on or before today, otherwise first valid date
  let best = validDates[0];
  for (const d of validDates) {
    if (d <= todayIso) {
      best = d;
    } else {
      break;
    }
  }
  return best;
}

const CURRENT_EMPLOI: EmploiDuTemps = {
  id: 1,
  semestre: "Semestre 1 (S1)",
  anneeUniversitaire: "2025 - 2026",
};

const CURRENT_CLASSE: Classe = {
  id: 12,
  nom: "DSI3.3",
  niveau: "Licence 3ème Année",
  effectif: 28,
};

const CURRENT_GROUPE_TP: GroupeTP = {
  id: 3,
  nom: "Groupe TP 1",
  capacite: 15,
};

function getCurrentAcademicSemestre(date = new Date()): "S1" | "S2" {
  const month = date.getMonth(); // 0 = Jan, 1 = Feb, ..., 8 = Sep, 11 = Dec
  return month === 0 || month >= 8 ? "S1" : "S2";
}

interface RoleEnseignantProps {
  currentUser: User;
  activeTab: EnseignantTab;
  onUpdateUser: (updatedUser: User) => void;
}

export default function RoleEnseignant({
  currentUser, activeTab, onUpdateUser,
}: RoleEnseignantProps) {
  const [absences, setAbsences] = useState<any[]>([]);
  const [timetableData, setTimetableData] = useState<SeanceView[]>([]);
  const [classesList, setClassesList] = useState<any[]>([]);
  const [matieresList, setMatieresList] = useState<any[]>([]);
  const [studentsList, setStudentsList] = useState<any[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [deletingAbsenceId, setDeletingAbsenceId] = useState<number | null>(null);
  const [updatingAbsenceId, setUpdatingAbsenceId] = useState<number | null>(null);
  const [notes, setNotes] = useState<
    Array<{
      id: number;
      etudiantId?: string;
      etudiant: string;
      matricule: string;
      matiere: string;
      note: number;
      coefficient: number;
      semestre: string;
      typeNote: "DS" | "TP" | "Examen";
    }>
  >([]);
  const [noteClasse, setNoteClasse] = useState("");
  const [noteEtudiantId, setNoteEtudiantId] = useState("");
  const [noteMatiere, setNoteMatiere] = useState("");
  const [noteType, setNoteType] = useState<"DS" | "TP" | "Examen">("DS");
  const [noteValeur, setNoteValeur] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [editNoteValeur, setEditNoteValeur] = useState("");
  const [deletingNoteId, setDeletingNoteId] = useState<number | null>(null);
  const [updatingSeanceStatutId, setUpdatingSeanceStatutId] = useState<number | null>(null);
  const [bulkSeanceLoading, setBulkSeanceLoading] = useState(false);
  const [refusingTarget, setRefusingTarget] = useState<
    { type: "single"; session: SeanceView } | { type: "bulk" } | null
  >(null);
  const [refusalCause, setRefusalCause] = useState("");
  const [refusalError, setRefusalError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Academic year bounds (1 Septembre -> 1 Juin)
  const academicYear = useMemo(() => getAcademicYearBounds(), []);

  // Form states for adding absence
  const [selectedClasse, setSelectedClasse] = useState("");
  const [absenceEtudiantId, setAbsenceEtudiantId] = useState("");
  const [absenceDate, setAbsenceDate] = useState("");
  const [selectedSeanceId, setSelectedSeanceId] = useState("");
  const [absenceMotif, setAbsenceMotif] = useState("");
  const [absenceJustifiee, setAbsenceJustifiee] = useState(false);

  // Custom calendar popover state
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const calendarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (calendarRef.current && !calendarRef.current.contains(e.target as Node)) {
        setCalendarOpen(false);
      }
    }
    if (calendarOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [calendarOpen]);

  useEffect(() => {
    async function loadData() {
      try {
        setLoadingData(true);
        const userEtabId = currentUser.etablissementId || 1;
        const [absencesDb, classesDb, profilesDb, notesDb, matieresDb] = await Promise.all([
          SupabaseService.getAbsences(userEtabId).catch(() => []),
          SupabaseService.getClasses(userEtabId).catch(() => []),
          SupabaseService.getProfiles().catch(() => []),
          SupabaseService.getNotes(userEtabId).catch(() => []),
          SupabaseService.getMatieres(userEtabId).catch(() => []),
        ]);
        const sessions =
          typeof currentUser.id === "string"
            ? await fetchLiveTimetable({ enseignantId: currentUser.id }).catch(() => [])
            : classesDb && classesDb.length > 0
              ? await fetchLiveTimetable(classesDb[0].id).catch(() => [])
              : [];
        setTimetableData(sessions);

        const fetchedClasses = classesDb || [];
        setClassesList(fetchedClasses);
        setMatieresList(matieresDb || []);

        const etudiants = (profilesDb || []).filter((p: any) => p.role === "Etudiant" && (p.etablissement_id === userEtabId || !userEtabId));
        setStudentsList(etudiants);

        if (absencesDb && absencesDb.length > 0) {
          setAbsences(
            absencesDb.map((a: any) => ({
              id: a.id,
              date: a.date,
              motif: a.motif || "Absence cours",
              justifiee: a.justifiee,
              etudiantId: a.etudiant_id,
              etudiantNom: a.profiles ? `${a.profiles.prenom} ${a.profiles.nom}` : (a.etudiant_id ? `Étudiant #${String(a.etudiant_id).slice(0, 6)}` : "Étudiant"),
              matricule: a.profiles?.matricule,
              seanceId: a.seance_id,
              classeNom: a.seances?.classes?.nom,
              matiereNom: a.seances?.matieres?.intitule,
              creneau: formatTimeSlotArrow(a.seances?.heure_debut, a.seances?.heure_fin),
            }))
          );
        }
        setNotes(
          (notesDb || []).map((n: any) => ({
            id: n.id,
            etudiantId: n.etudiant_id,
            etudiant: n.etudiant_nom || "Étudiant",
            matricule: n.matricule || "ETU",
            matiere: n.matiere,
            note: Number(n.note),
            coefficient: Number(n.coefficient || 1),
            semestre: n.semestre || "S1",
            typeNote: n.type_note === "Examen" ? "Examen" : n.type_note === "TP" ? "TP" : "DS",
          }))
        );
      } catch (err) {
        console.error("Error loading enseignant data:", err);
      } finally {
        setLoadingData(false);
      }
    }
    loadData();
  }, [currentUser]);

  // Only accepted seances can be used for absences and grades
  const acceptedTimetableData = useMemo(
    () => timetableData.filter((s) => s.statut === "acceptee"),
    [timetableData]
  );

  // Only classes actually taught & accepted by this enseignant in their timetable
  const taughtClasses = useMemo(() => {
    const map = new Map<string, { id: number | string; nom: string; effectif: number; enrolledCount: number }>();
    for (const s of acceptedTimetableData) {
      const matched = classesList.find(
        (c) =>
          (s.classeId !== undefined && Number(c.id) === Number(s.classeId)) ||
          (s.raw?.classes?.nom && cleanEtablissementTag(s.raw.classes.nom).toLowerCase() === String(c.nom || "").toLowerCase())
      );
      const nom = matched?.nom || cleanEtablissementTag(s.raw?.classes?.nom || "");
      if (!nom) continue;
      if (!map.has(nom)) {
        const enrolledCount = studentsList.filter(
          (st) => (st.specialite || st.classe_nom || st.classe || "").trim().toLowerCase() === nom.trim().toLowerCase()
        ).length;
        map.set(nom, {
          id: matched?.id ?? s.classeId ?? nom,
          nom,
          effectif: matched?.effectif ?? s.raw?.classes?.effectif ?? 0,
          enrolledCount,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.nom.localeCompare(b.nom));
  }, [acceptedTimetableData, classesList, studentsList]);

  // Seances in teacher's accepted timetable belonging to the selected class
  const seancesForSelectedClasse = useMemo(() => {
    if (!selectedClasse) return [];
    const selectedObj = taughtClasses.find((c) => c.nom === selectedClasse);
    return acceptedTimetableData.filter((s) => {
      if (selectedObj && s.classeId !== undefined && Number(s.classeId) === Number(selectedObj.id)) {
        return true;
      }
      const rawNom = cleanEtablissementTag(s.raw?.classes?.nom || "");
      return rawNom.toLowerCase() === selectedClasse.toLowerCase();
    });
  }, [acceptedTimetableData, selectedClasse, taughtClasses]);

  // Allowed weekdays (e.g. ["Lundi"]) for the selected class
  const allowedDaysForClasse = useMemo(() => {
    const daySet = new Set<string>();
    for (const s of seancesForSelectedClasse) {
      if (s.jour && DAY_NAME_TO_JS[s.jour]) {
        daySet.add(s.jour);
      }
    }
    return DAYS.filter((d) => daySet.has(d));
  }, [seancesForSelectedClasse]);

  // All valid dates in academic year (1 Sept -> min(today, 1 Juin)) matching allowedDaysForClasse
  const todayIso = toIsoDateLocal(new Date());
  const validDatesForClasse = useMemo(
    () =>
      generateValidSessionDates(academicYear.startYear, academicYear.endYear, allowedDaysForClasse).filter(
        (iso) => iso <= todayIso
      ),
    [academicYear.startYear, academicYear.endYear, allowedDaysForClasse, todayIso]
  );

  const validDatesSet = useMemo(() => new Set(validDatesForClasse), [validDatesForClasse]);

  // Keep calendar month synced with the currently selected absenceDate
  useEffect(() => {
    if (!absenceDate) return;
    const [y, m] = absenceDate.split("-").map(Number);
    if (y && m) {
      setCalendarMonth({ year: y, month: m - 1 });
    }
  }, [absenceDate]);

  const now = new Date();
  const maxCalendarYear = Math.min(academicYear.endYear, now.getFullYear());
  const maxCalendarMonth =
    academicYear.endYear === now.getFullYear()
      ? Math.min(5, now.getMonth())
      : academicYear.endYear < now.getFullYear()
        ? 5
        : now.getMonth();

  const canGoPrevMonth =
    calendarMonth.year > academicYear.startYear ||
    (calendarMonth.year === academicYear.startYear && calendarMonth.month > 8);
  const canGoNextMonth =
    calendarMonth.year < maxCalendarYear ||
    (calendarMonth.year === maxCalendarYear && calendarMonth.month < maxCalendarMonth);

  const handlePrevMonth = () => {
    if (!canGoPrevMonth) return;
    setCalendarMonth((prev) =>
      prev.month === 0 ? { year: prev.year - 1, month: 11 } : { year: prev.year, month: prev.month - 1 }
    );
  };

  const handleNextMonth = () => {
    if (!canGoNextMonth) return;
    setCalendarMonth((prev) =>
      prev.month === 11 ? { year: prev.year + 1, month: 0 } : { year: prev.year, month: prev.month + 1 }
    );
  };

  const calendarDaysGrid = useMemo(() => {
    const firstOfMonth = new Date(calendarMonth.year, calendarMonth.month, 1);
    const daysInMonth = new Date(calendarMonth.year, calendarMonth.month + 1, 0).getDate();
    // Monday-first offset: Mon=0 .. Sun=6
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const cells: Array<{ iso: string; dayNum: number; valid: boolean } | null> = [];
    for (let i = 0; i < startOffset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = toIsoDateLocal(new Date(calendarMonth.year, calendarMonth.month, d));
      cells.push({ iso, dayNum: d, valid: validDatesSet.has(iso) });
    }
    return cells;
  }, [calendarMonth, validDatesSet]);

  // Seances (time slots) available for the selected class on the selected date's weekday
  const availableSeancesForDate = useMemo(() => {
    if (!absenceDate) return [];
    const dayName = getWeekdayNameFromIso(absenceDate);
    if (!dayName) return [];
    return seancesForSelectedClasse
      .filter((s) => s.jour === dayName)
      .sort((a, b) => {
        const da = (a.raw?.heure_debut || a.timeSlot || "").toString();
        const db = (b.raw?.heure_debut || b.timeSlot || "").toString();
        return da.localeCompare(db);
      });
  }, [seancesForSelectedClasse, absenceDate]);

  // Auto-select first taught class when timetable loads
  useEffect(() => {
    if (taughtClasses.length === 0) {
      if (selectedClasse) setSelectedClasse("");
      return;
    }
    if (!taughtClasses.some((c) => c.nom === selectedClasse)) {
      setSelectedClasse(taughtClasses[0].nom);
      setAbsenceEtudiantId("");
    }
  }, [taughtClasses, selectedClasse]);

  // Keep absenceDate valid whenever selected class / validDatesForClasse changes
  useEffect(() => {
    if (validDatesForClasse.length === 0) {
      if (absenceDate) setAbsenceDate("");
      return;
    }
    if (!validDatesForClasse.includes(absenceDate)) {
      setAbsenceDate(pickDefaultValidDate(validDatesForClasse));
    }
  }, [validDatesForClasse, absenceDate]);

  // Keep selectedSeanceId valid whenever availableSeancesForDate changes
  useEffect(() => {
    if (availableSeancesForDate.length === 0) {
      if (selectedSeanceId) setSelectedSeanceId("");
      return;
    }
    if (!availableSeancesForDate.some((s) => String(s.id) === String(selectedSeanceId))) {
      setSelectedSeanceId(String(availableSeancesForDate[0].id));
    }
  }, [availableSeancesForDate, selectedSeanceId]);

  const [nom, setNom] = useState(currentUser.nom || "");
  const [prenom, setPrenom] = useState(currentUser.prenom || "");
  const [grade, setGrade] = useState(currentUser.grade || "");
  const [specialite, setSpecialite] = useState(currentUser.specialite || "");
  const [photo, setPhoto] = useState(currentUser.photo || "");
  const [uploadingImage, setUploadingImage] = useState(false);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated: User = { ...currentUser, nom, prenom, grade, specialite, photo };
    try {
      if (typeof currentUser.id === "string") {
        await SupabaseService.updateProfile(currentUser.id, { nom, prenom, grade, specialite, photo });
      }
    } catch (err) {
      console.warn("Could not sync profile:", err);
    }
    onUpdateUser(updated);
    setFormSuccess("Toutes les informations ont été mises à jour avec succès !");
    setTimeout(() => setFormSuccess(null), 4000);
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingImage(true);
      const publicUrl = await uploadAvatar(file, String(currentUser.id));
      setPhoto(publicUrl);
      setFormSuccess("Photo téléchargée avec succès !");
      setTimeout(() => setFormSuccess(null), 3000);
    } catch (err: any) {
      console.error("Upload error:", err);
    } finally {
      setUploadingImage(false);
    }
  };

  const handleRecordAbsence = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (!selectedClasse || !taughtClasses.some((c) => c.nom === selectedClasse)) {
      setPasswordError("Vous ne pouvez enregistrer une absence que pour une classe de votre emploi du temps.");
      return;
    }
    if (!absenceDate || !absenceMotif || !absenceEtudiantId || !selectedSeanceId) {
      setPasswordError("Veuillez sélectionner la classe, l'étudiant, la date, le créneau horaire et saisir le motif.");
      return;
    }
    if (absenceDate < academicYear.minDate || absenceDate > academicYear.maxDate) {
      setPasswordError(
        `La date doit être comprise dans l'année universitaire (${academicYear.minDate} au ${academicYear.maxDate}).`
      );
      return;
    }
    if (absenceDate > toIsoDateLocal(new Date())) {
      setPasswordError("Impossible d'enregistrer une absence pour une date future.");
      return;
    }
    const chosenDay = getWeekdayNameFromIso(absenceDate);
    if (!chosenDay || !allowedDaysForClasse.includes(chosenDay as any)) {
      setPasswordError(
        `Date invalide : vous n'enseignez ${selectedClasse} que le(s) ${allowedDaysForClasse.join(", ")}.`
      );
      return;
    }
    const chosenSeance = availableSeancesForDate.find((s) => String(s.id) === String(selectedSeanceId));
    if (!chosenSeance) {
      setPasswordError("Veuillez choisir un créneau horaire valide correspondant à votre emploi du temps.");
      return;
    }

    try {
      setActionLoading(true);
      const selectedStudent = studentsList.find((s) => String(s.id) === String(absenceEtudiantId));
      const studentLabel = selectedStudent
        ? `${selectedStudent.prenom} ${selectedStudent.nom}`
        : `Étudiant #${String(absenceEtudiantId).slice(0, 6)}`;
      const creneauLabel = formatTimeSlotArrow(
        chosenSeance.raw?.heure_debut,
        chosenSeance.raw?.heure_fin,
        chosenSeance.timeSlot
      );

      let createdId = Date.now();
      try {
        const res = await SupabaseService.createAbsence({
          date: absenceDate,
          motif: absenceMotif.trim(),
          justifiee: absenceJustifiee,
          etudiant_id: String(absenceEtudiantId),
          seance_id: Number(chosenSeance.id),
        });
        if (res?.id) createdId = res.id;
      } catch (dbErr) {
        console.warn("Notice: absence saved locally/fallback:", dbErr);
      }

      const newAbsence = {
        id: createdId,
        date: absenceDate,
        motif: absenceMotif.trim(),
        justifiee: absenceJustifiee,
        etudiantId: absenceEtudiantId,
        etudiantNom: studentLabel,
        matricule: selectedStudent?.matricule,
        seanceId: chosenSeance.id,
        classeNom: selectedClasse,
        matiereNom: chosenSeance.matiere,
        creneau: creneauLabel,
      };

      setAbsences((prev) => [newAbsence, ...prev]);
      setAbsenceMotif("");
      setAbsenceJustifiee(false);
      setFormSuccess(`Absence enregistrée pour ${studentLabel} (${selectedClasse} · ${creneauLabel}) !`);
      setTimeout(() => setFormSuccess(null), 4000);
    } catch (err: any) {
      console.error("Error recording absence:", err);
      setPasswordError(err?.message || "Erreur lors de l'enregistrement de l'absence.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteAbsence = async (id: number) => {
    try {
      setDeletingAbsenceId(id);
      await SupabaseService.deleteAbsence(id).catch(() => { });
      setAbsences((prev) => prev.filter((a) => a.id !== id));
      setFormSuccess("Absence supprimée.");
      setTimeout(() => setFormSuccess(null), 3000);
    } catch (err: any) {
      console.error("Error deleting absence:", err);
    } finally {
      setDeletingAbsenceId(null);
    }
  };

  const handleUpdateAbsenceJustification = async (
    item: Absence,
    approve: boolean
  ) => {
    try {
      setUpdatingAbsenceId(item.id);
      const cleanedMotif = (item.motif || "")
        .replace(/^\[Justification en attente\]\s*/i, "")
        .replace(/^\[Justification refusée\]\s*/i, "")
        .trim();

      const nextMotif = approve
        ? cleanedMotif || "Absence justifiée"
        : cleanedMotif
          ? `[Justification refusée] ${cleanedMotif}`
          : "Absence non justifiée";

      await SupabaseService.updateAbsence(item.id, {
        justifiee: approve,
        motif: nextMotif,
      });

      setAbsences((prev) =>
        prev.map((a) =>
          a.id === item.id ? { ...a, justifiee: approve, motif: nextMotif } : a
        )
      );
      setFormSuccess(
        approve
          ? "Absence marquée comme justifiée."
          : "Justification refusée."
      );
      setTimeout(() => setFormSuccess(null), 3000);
    } catch (err: any) {
      console.error("Error updating absence justification:", err);
    } finally {
      setUpdatingAbsenceId(null);
    }
  };

  // Strictly filter students belonging to the selected taught class
  const filteredStudents = useMemo(() => {
    if (!selectedClasse) return [];
    const target = selectedClasse.trim().toLowerCase();
    return studentsList.filter((s) => {
      const studentClasse = (s.specialite || s.classe_nom || s.classe || "").trim().toLowerCase();
      return studentClasse === target;
    });
  }, [studentsList, selectedClasse]);

  const justifiedCount = absences.filter((a) => a.justifiee).length;
  const unjustifiedCount = absences.filter((a) => !a.justifiee).length;

  const taughtMatieres = useMemo(() => {
    const set = new Set<string>();
    for (const s of acceptedTimetableData) {
      if (s.matiere) set.add(s.matiere);
    }
    return Array.from(set);
  }, [acceptedTimetableData]);

  useEffect(() => {
    if (taughtClasses.length === 0) {
      if (noteClasse) setNoteClasse("");
      return;
    }
    if (!taughtClasses.some((c) => c.nom === noteClasse)) {
      setNoteClasse(taughtClasses[0].nom);
    }
  }, [taughtClasses, noteClasse]);

  useEffect(() => {
    if (taughtMatieres.length === 0) {
      if (noteMatiere) setNoteMatiere("");
      return;
    }
    if (!taughtMatieres.includes(noteMatiere)) {
      setNoteMatiere(taughtMatieres[0]);
    }
  }, [taughtMatieres, noteMatiere]);

  const noteFilteredStudents = useMemo(() => {
    if (!noteClasse) return [];
    const target = noteClasse.trim().toLowerCase();
    return studentsList.filter((s) => {
      const studentClasse = (s.specialite || s.classe_nom || s.classe || "").trim().toLowerCase();
      return studentClasse === target;
    });
  }, [studentsList, noteClasse]);

  const teacherNotes = useMemo(() => {
    if (taughtMatieres.length === 0) return [];
    const lowerMatieres = new Set(taughtMatieres.map((m) => m.trim().toLowerCase()));
    return notes.filter((n) => lowerMatieres.has((n.matiere || "").trim().toLowerCase()));
  }, [notes, taughtMatieres]);

  const selectedMatiereObj = useMemo(
    () =>
      matieresList.find(
        (m) => m.intitule && m.intitule.trim().toLowerCase() === noteMatiere.trim().toLowerCase()
      ) || null,
    [matieresList, noteMatiere]
  );

  const allowedNoteTypes = useMemo(() => {
    const hasCours = selectedMatiereObj ? (selectedMatiereObj.has_cours ?? true) : true;
    const hasTp = Boolean(selectedMatiereObj?.has_tp);
    const types: Array<"DS" | "TP" | "Examen"> = [];
    if (hasCours) types.push("DS");
    if (hasTp) types.push("TP");
    if (hasCours) types.push("Examen");
    return types.length > 0 ? types : (["DS", "Examen"] as Array<"DS" | "TP" | "Examen">);
  }, [selectedMatiereObj]);

  useEffect(() => {
    if (!allowedNoteTypes.includes(noteType)) {
      setNoteType(allowedNoteTypes[0]);
    }
  }, [allowedNoteTypes, noteType]);

  const currentSemestre = getCurrentAcademicSemestre();

  const moyenneNotes =
    teacherNotes.length > 0
      ? (
        teacherNotes.reduce((sum, n) => sum + n.note, 0) / teacherNotes.length
      ).toFixed(2)
      : "0.00";

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    const student = studentsList.find((s) => String(s.id) === String(noteEtudiantId));
    if (!student || !noteMatiere.trim() || !noteValeur) {
      setPasswordError("Veuillez sélectionner un étudiant, une matière et saisir une note.");
      return;
    }
    if (!allowedNoteTypes.includes(noteType)) {
      setPasswordError(`La matière ${noteMatiere.trim()} n'autorise pas le type d'évaluation "${noteType}".`);
      return;
    }
    const val = parseFloat(noteValeur);
    if (isNaN(val) || val < 0 || val > 20) {
      setPasswordError("La note doit être comprise entre 0 et 20.");
      return;
    }
    const autoSemestre = getCurrentAcademicSemestre();
    const fullName = `${student.prenom || ""} ${student.nom || ""}`.trim();
    const matricule = student.matricule || "ETU";
    const duplicate = notes.find((n) => {
      const sameStudent =
        (n.etudiantId && String(n.etudiantId) === String(student.id)) ||
        (n.matricule && n.matricule.trim().toLowerCase() === matricule.trim().toLowerCase());
      const sameMatiere =
        n.matiere.trim().toLowerCase() === noteMatiere.trim().toLowerCase();
      const sameSemestre = (n.semestre || "S1") === autoSemestre;
      const sameType = (n.typeNote || "DS") === noteType;
      return sameStudent && sameMatiere && sameSemestre && sameType;
    });
    if (duplicate) {
      setPasswordError(
        `${fullName} possède déjà une note de ${noteType} pour ${noteMatiere.trim()} (${autoSemestre}). Vous pouvez la modifier directement dans le tableau.`
      );
      return;
    }
    try {
      setActionLoading(true);
      const userEtabId = currentUser.etablissementId || 1;
      const created = await SupabaseService.createNote({
        etudiant_id: String(student.id),
        etudiant_nom: fullName,
        matricule,
        matiere: noteMatiere.trim(),
        note: val,
        coefficient: 1,
        type_note: noteType,
        semestre: autoSemestre,
        etablissement_id: userEtabId,
      });
      setNotes((prev) => [
        {
          id: created.id,
          etudiantId: String(student.id),
          etudiant: fullName,
          matricule,
          matiere: noteMatiere.trim(),
          note: val,
          coefficient: 1,
          semestre: autoSemestre,
          typeNote: noteType,
        },
        ...prev,
      ]);
      setNoteEtudiantId("");
      setNoteValeur("");
      setFormSuccess("Note enregistrée avec succès !");
      setTimeout(() => setFormSuccess(null), 4000);
    } catch (err: any) {
      console.error("Error creating note:", err);
      setPasswordError(err?.message || "Erreur lors de l'enregistrement de la note.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveEditNote = async (id: number) => {
    const val = parseFloat(editNoteValeur);
    if (isNaN(val) || val < 0 || val > 20) {
      setPasswordError("La note doit être comprise entre 0 et 20.");
      return;
    }
    try {
      setActionLoading(true);
      await SupabaseService.updateNote(id, {
        note: val,
        etablissement_id: currentUser.etablissementId || 1,
      });
      setNotes((prev) =>
        prev.map((n) => (n.id === id ? { ...n, note: val } : n))
      );
      setEditingNoteId(null);
      setFormSuccess("Note mise à jour avec succès !");
      setTimeout(() => setFormSuccess(null), 3000);
    } catch (err: any) {
      console.error("Error updating note:", err);
      setPasswordError(err?.message || "Erreur lors de la mise à jour de la note.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleAcceptSeance = async (seanceId: number) => {
    try {
      setUpdatingSeanceStatutId(seanceId);
      await SupabaseService.updateSeance(seanceId, {
        statut: "acceptee",
        motif_refus: null,
      });
      setTimetableData((prev) =>
        prev.map((s) =>
          s.id === seanceId ? { ...s, statut: "acceptee", motifRefus: null } : s
        )
      );
      setFormSuccess("Séance acceptée.");
      setTimeout(() => setFormSuccess(null), 3500);
    } catch (err: any) {
      console.error("Error accepting seance:", err);
      setPasswordError(err?.message || "Erreur lors de l'acceptation de la séance.");
    } finally {
      setUpdatingSeanceStatutId(null);
    }
  };

  const handleBulkAcceptSeances = async () => {
    if (typeof currentUser.id !== "string" || timetableData.length === 0) return;
    try {
      setBulkSeanceLoading(true);
      await SupabaseService.updateSeancesStatutByEnseignant(
        currentUser.id,
        "acceptee",
        null
      );
      setTimetableData((prev) =>
        prev.map((s) => ({ ...s, statut: "acceptee", motifRefus: null }))
      );
      setFormSuccess("Toutes vos séances ont été acceptées.");
      setTimeout(() => setFormSuccess(null), 4000);
    } catch (err: any) {
      console.error("Error bulk accepting seances:", err);
      setPasswordError(err?.message || "Erreur lors de la validation globale.");
    } finally {
      setBulkSeanceLoading(false);
    }
  };

  const handleOpenRefuseModal = (
    target: { type: "single"; session: SeanceView } | { type: "bulk" }
  ) => {
    setRefusingTarget(target);
    setRefusalCause("");
    setRefusalError(null);
  };

  const handleConfirmRefusal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refusingTarget) return;
    const cleanCause = refusalCause.trim();
    if (!cleanCause) {
      setRefusalError("Veuillez indiquer la cause du refus.");
      return;
    }

    try {
      if (refusingTarget.type === "single") {
        const seanceId = refusingTarget.session.id;
        setUpdatingSeanceStatutId(seanceId);
        await SupabaseService.updateSeance(seanceId, {
          statut: "refusee",
          motif_refus: cleanCause,
        });
        setTimetableData((prev) =>
          prev.map((s) =>
            s.id === seanceId
              ? { ...s, statut: "refusee", motifRefus: cleanCause }
              : s
          )
        );
        setFormSuccess("Séance refusée avec motif enregistré.");
      } else {
        if (typeof currentUser.id !== "string") return;
        setBulkSeanceLoading(true);
        await SupabaseService.updateSeancesStatutByEnseignant(
          currentUser.id,
          "refusee",
          cleanCause
        );
        setTimetableData((prev) =>
          prev.map((s) => ({ ...s, statut: "refusee", motifRefus: cleanCause }))
        );
        setFormSuccess("Toutes vos séances ont été refusées avec motif enregistré.");
      }
      setRefusingTarget(null);
      setRefusalCause("");
      setTimeout(() => setFormSuccess(null), 4000);
    } catch (err: any) {
      console.error("Error refusing seance:", err);
      setRefusalError(err?.message || "Erreur lors de l'enregistrement du refus.");
    } finally {
      setUpdatingSeanceStatutId(null);
      setBulkSeanceLoading(false);
    }
  };

  const handleDeleteNote = async (id: number) => {
    try {
      setDeletingNoteId(id);
      await SupabaseService.deleteNote(id);
      setNotes((prev) => prev.filter((n) => n.id !== id));
      setFormSuccess("Note supprimée avec succès !");
      setTimeout(() => setFormSuccess(null), 3000);
    } catch (err: any) {
      console.error("Error deleting note:", err);
    } finally {
      setDeletingNoteId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-2">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-secondary tracking-tight">
          {activeTab === "seances" && "Mes séances"}
          {activeTab === "absences" && "Gérer les absences"}
          {activeTab === "notes" && "Gérer Fiche des notes"}
          {activeTab === "profile" && "Mon profil"}
        </h1>
        <p className="text-xs sm:text-sm text-secondary/65 font-medium mt-1">
          {activeTab === "seances" && "Consultez et gérez vos séances d'enseignement planifiées cette semaine."}
          {activeTab === "absences" && "Enregistrez les absences des étudiants lors de vos séances de cours, TD et TP."}
          {activeTab === "notes" && "Saisissez, modifiez et suivez les notes des étudiants pour vos matières."}
          {activeTab === "profile" && "Consultez et modifiez vos informations de compte enseignant."}
        </p>
      </div>
      {formSuccess && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2.5 animate-fadeIn shadow-xs">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="font-medium">{formSuccess}</span>
        </div>
      )}

      {/* ================= TAB 1: EMPLOI DU TEMPS ================= */}
      {activeTab === "seances" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-secondary/15 bg-primary/90 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-secondary/50 uppercase tracking-wider block">
                Nombre de séances
              </span>
              <span className="text-2xl font-extrabold text-secondary mt-1 block">
                {timetableData.length} séance{timetableData.length > 1 ? "s" : ""}
              </span>
              <span className="text-[10px] text-secondary/60 font-medium mt-0.5 block">
                {(timetableData.length * 1.5).toFixed(1)}h par semaine
              </span>
            </div>
            <div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider block">
                Répartition (COURS / TD / TP)
              </span>
              <span className="text-lg font-extrabold text-indigo-600 dark:text-indigo-400 mt-1.5 block">
                {timetableData.filter((s) => s.type === "COURS").length} COURS ·{" "}
                {timetableData.filter((s) => s.type === "TD").length} TD ·{" "}
                {timetableData.filter((s) => s.type === "TP").length} TP
              </span>
            </div>
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">
                Classes enseignées
              </span>
              <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 block">
                {taughtClasses.length}
              </span>
              <span className="text-[10px] text-secondary/60 font-medium mt-0.5 block">
                {taughtClasses.map((c) => c.nom).join(", ") || "Aucune classe"}
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-secondary/15 bg-primary/95 shadow-2xl backdrop-blur-xl overflow-hidden">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 border-b border-secondary/15 bg-secondary/[0.02]">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-accent/15 border border-accent/30 flex items-center justify-center text-accent">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-extrabold text-secondary block">
                    Mon Emploi du Temps · {currentUser.prenom} {currentUser.nom}
                  </span>
                  <span className="text-[11px] text-secondary/55 font-medium">
                    Année Universitaire {academicYear.label} ·{" "}
                    <strong className="text-amber-600 dark:text-amber-400">
                      {timetableData.filter((s) => (s.statut || "en_attente") === "en_attente").length} en attente
                    </strong>{" "}
                    ·{" "}
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {timetableData.filter((s) => s.statut === "acceptee").length} acceptée(s)
                    </strong>{" "}
                    ·{" "}
                    <strong className="text-rose-600 dark:text-rose-400">
                      {timetableData.filter((s) => s.statut === "refusee").length} refusée(s)
                    </strong>
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="px-3 py-1 rounded-xl bg-accent/10 border border-accent/25 text-accent flex items-center gap-1.5 font-bold">
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    {timetableData.length} séance{timetableData.length > 1 ? "s" : ""} /{" "}
                    {(timetableData.length * 1.5).toFixed(1)}h par semaine
                  </span>
                </div>
                {timetableData.length > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={bulkSeanceLoading}
                      onClick={handleBulkAcceptSeances}
                      className="px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-bold text-xs border border-emerald-500/25 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      Tout accepter
                    </button>
                    <button
                      type="button"
                      disabled={bulkSeanceLoading}
                      onClick={() => handleOpenRefuseModal({ type: "bulk" })}
                      className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 font-bold text-xs border border-rose-500/25 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      Tout refuser
                    </button>
                  </>
                )}
              </div>
            </div>
            {loadingData ? (
              <TimetableLoadingSkeleton />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left min-w-[950px]">
                  <thead>
                    <tr className="border-b border-secondary/20 bg-secondary/5 text-secondary">
                      <th className="py-3 px-3.5 border-r border-secondary/15 text-xs font-extrabold text-secondary tracking-wider text-center w-28">
                        Jour
                      </th>
                      {TIME_SLOTS.map((slot) => (
                        <th
                          key={slot.timeLabel}
                          className="py-3 px-3 border-r border-secondary/15 last:border-r-0 text-center text-xs font-bold text-secondary tracking-tight"
                        >
                          <span className="block">{slot.timeLabel}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-secondary/15">
                    {DAYS.map((day) => (
                      <tr key={day} className="hover:bg-secondary/[0.02] transition-colors">
                        <td className="py-4 px-3.5 border-r border-secondary/15 text-xs font-extrabold text-secondary text-center align-middle bg-secondary/[0.02]">
                          {day}
                        </td>

                        {TIME_SLOTS.map((slot) => {
                          const session = timetableData.find(
                            (s) => s.jour === day && s.timeSlot === slot.timeLabel
                          );

                          return (
                            <td
                              key={slot.timeLabel}
                              className="py-3 px-3 border-r border-secondary/15 last:border-r-0 align-top w-[14.5%] min-h-[110px]"
                            >
                              {session ? (
                                <div className="flex flex-col gap-1.5 text-[11px] leading-tight">
                                  <div className="flex items-start gap-1.5 font-bold text-secondary text-[11.5px] group-hover:text-accent transition-colors">
                                    <span className="text-accent shrink-0 text-xs">♪</span>
                                    <span>
                                      <strong className="font-semibold text-secondary/60">
                                        Matière:{" "}
                                      </strong>
                                      {session.matiere}
                                    </span>
                                  </div>

                                  <div className="flex items-start gap-1.5 text-secondary/80 font-medium">
                                    <span className="text-emerald-500 shrink-0 text-xs">👤</span>
                                    <span>
                                      <strong className="font-semibold text-secondary/60">
                                        Enseignant:{" "}
                                      </strong>
                                      {session.enseignant}
                                    </span>
                                  </div>

                                  <div className="flex items-start gap-1.5 text-secondary/80 font-medium">
                                    <span className="text-amber-500 shrink-0 text-xs">🚪</span>
                                    <span>
                                      <strong className="font-semibold text-secondary/60">
                                        Salle:{" "}
                                      </strong>
                                      <span className="font-bold text-secondary">
                                        {session.salle}
                                      </span>
                                    </span>
                                  </div>

                                  <div className="flex items-start gap-1.5 text-secondary/80 font-medium">
                                    <span className="text-indigo-500 shrink-0 text-xs">👥</span>
                                    <span>
                                      <strong className="font-semibold text-secondary/60">
                                        Groupe:{" "}
                                      </strong>
                                      {session.groupe}
                                    </span>
                                  </div>

                                  <div className="pt-1.5 mt-1 border-t border-secondary/10 flex items-center justify-between gap-1">
                                    <span
                                      className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[9.5px] font-bold border ${session.statut === "acceptee"
                                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
                                        : session.statut === "refusee"
                                          ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25"
                                          : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25"
                                        }`}
                                    >
                                      {session.statut === "acceptee"
                                        ? "Acceptée"
                                        : session.statut === "refusee"
                                          ? "Refusée"
                                          : "En attente"}
                                    </span>

                                    <div className="inline-flex items-center gap-1">
                                      {session.statut !== "acceptee" && (
                                        <button
                                          type="button"
                                          disabled={updatingSeanceStatutId === session.id}
                                          onClick={() => handleAcceptSeance(session.id)}
                                          className="px-2 py-0.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-bold text-[10px] border border-emerald-500/25 transition-colors disabled:opacity-40 cursor-pointer"
                                          title="Accepter cette séance"
                                        >
                                          Accepter
                                        </button>
                                      )}
                                      {session.statut !== "refusee" && (
                                        <button
                                          type="button"
                                          disabled={updatingSeanceStatutId === session.id}
                                          onClick={() =>
                                            handleOpenRefuseModal({ type: "single", session })
                                          }
                                          className="px-2 py-0.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 font-bold text-[10px] border border-rose-500/25 transition-colors disabled:opacity-40 cursor-pointer"
                                          title="Refuser cette séance"
                                        >
                                          Refuser
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  {session.statut === "refusee" && session.motifRefus && (
                                    <div className="mt-1 px-1.5 py-1 rounded-md bg-rose-500/10 border border-rose-500/20 text-[10px] text-rose-600 dark:text-rose-400 leading-tight">
                                      <span className="font-bold">Cause :</span> {session.motifRefus}
                                    </div>
                                  )}
                                </div>
                              ) : null}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Cause du refus de séance(s) */}
      {refusingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl border border-secondary/15 bg-primary shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-rose-500/10 border-b border-rose-500/20 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-rose-500 text-white flex items-center justify-center">
                  <AlertCircle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-secondary">
                    {refusingTarget.type === "bulk"
                      ? "Refuser toutes les séances"
                      : "Refuser la séance"}
                  </h3>
                  <p className="text-[11px] text-secondary/65">
                    {refusingTarget.type === "bulk"
                      ? "Indiquez la cause de votre refus pour le directeur de département"
                      : `${refusingTarget.session.jour} · ${refusingTarget.session.timeSlot} (${refusingTarget.session.matiere})`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRefusingTarget(null)}
                className="p-1.5 rounded-xl text-secondary/50 hover:text-secondary hover:bg-secondary/10 transition-colors"
              >
                <span className="text-xs font-bold">✕</span>
              </button>
            </div>

            <form onSubmit={handleConfirmRefusal} className="p-6 space-y-4">
              {refusalError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{refusalError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-secondary/75 mb-1.5">
                  Cause du refus *
                </label>
                <textarea
                  rows={3}
                  required
                  value={refusalCause}
                  onChange={(e) => setRefusalCause(e.target.value)}
                  placeholder="Ex: Chevauchement horaire, indisponibilité sur ce créneau, salle inadaptée..."
                  className="w-full p-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs font-medium text-secondary focus:outline-none focus:ring-2 focus:ring-rose-500/50 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-secondary/10">
                <button
                  type="button"
                  onClick={() => setRefusingTarget(null)}
                  className="px-4 py-2 rounded-xl border border-secondary/15 text-secondary text-xs font-semibold hover:bg-secondary/5 transition-colors"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={bulkSeanceLoading || updatingSeanceStatutId !== null}
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-md disabled:opacity-50"
                >
                  {bulkSeanceLoading || updatingSeanceStatutId !== null
                    ? "Enregistrement..."
                    : "Confirmer le refus"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= TAB 2: GÉRER LES ABSENCES ================= */}
      {activeTab === "absences" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-secondary/15 bg-primary/90 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-secondary/50 uppercase tracking-wider block">Total Absences</span>
              <span className="text-2xl font-extrabold text-secondary mt-1 block">{absences.length}</span>
              <span className="text-[10px] text-secondary/60 font-medium mt-0.5 block">Enregistrées cette semaine</span>
            </div>
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">Justifiées</span>
              <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 block">{justifiedCount}</span>
            </div>
            <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-red-600 dark:text-red-400 uppercase tracking-wider block">Non Justifiées</span>
              <span className="text-2xl font-extrabold text-red-600 dark:text-red-400 mt-1 block">{unjustifiedCount}</span>
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-1 lg:order-2 rounded-3xl border border-secondary/15 bg-primary/90 p-5 sm:p-6 shadow-2xl backdrop-blur-xl h-fit">
              <div className="mb-5 pb-3 border-b border-secondary/10">
                <h3 className="text-sm font-extrabold text-secondary flex items-center gap-2"><Plus className="w-4 h-4 text-accent" /> Enregistrer une absence</h3>
                <p className="text-[11px] text-secondary/50 font-medium mt-1">Saisissez l'absence d'un étudiant pour une séance donnée</p>
              </div>
              <form onSubmit={handleRecordAbsence} className="space-y-4">
                {!loadingData && taughtClasses.length === 0 && (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-400 text-xs flex items-start gap-2.5">
                    <Info className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Aucune classe n&apos;est encore planifiée dans votre emploi du temps. Vous ne pouvez enregistrer des absences que pour les classes que vous enseignez.
                    </span>
                  </div>
                )}

                {passwordError && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{passwordError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-secondary/70 mb-1">
                      Classe (selon votre emploi)
                    </label>
                    <select
                      required
                      disabled={taughtClasses.length === 0}
                      value={selectedClasse}
                      onChange={(e) => {
                        setSelectedClasse(e.target.value);
                        setAbsenceEtudiantId("");
                        setPasswordError(null);
                      }}
                      className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-primary text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-50"
                    >
                      {taughtClasses.length === 0 ? (
                        <option value="">Aucune classe assignée</option>
                      ) : (
                        taughtClasses.map((c) => (
                          <option key={c.id} value={c.nom}>
                            {c.nom} ({c.enrolledCount}/{c.effectif || 0} inscrits)
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-secondary/70 mb-1">Étudiant absent</label>
                    <select
                      required
                      disabled={taughtClasses.length === 0 || filteredStudents.length === 0}
                      value={absenceEtudiantId}
                      onChange={(e) => setAbsenceEtudiantId(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-primary text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-50"
                    >
                      <option value="">-- Choisir un étudiant --</option>
                      {filteredStudents.length > 0 ? (
                        filteredStudents.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.prenom} {st.nom} {st.matricule ? `(${st.matricule})` : ""}
                          </option>
                        ))
                      ) : (
                        <option value="" disabled>
                          Aucun étudiant inscrit dans {selectedClasse || "cette classe"}
                        </option>
                      )}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
                  <div className="relative" ref={calendarRef}>
                    <label className="block text-xs font-semibold text-secondary/70 mb-1">
                      Date de la séance
                      {allowedDaysForClasse.length > 0 && (
                        <span className="ml-1.5 text-[10px] font-bold text-accent">
                          ({allowedDaysForClasse.join(", ")})
                        </span>
                      )}
                    </label>
                    <button
                      type="button"
                      disabled={validDatesForClasse.length === 0}
                      onClick={() => setCalendarOpen((o) => !o)}
                      className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-primary text-xs text-secondary font-medium flex items-center justify-between gap-2 hover:border-accent/50 focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Calendar className="w-3.5 h-3.5 text-accent shrink-0" />
                        <span>
                          {absenceDate ? formatFrenchDateLabel(absenceDate) : "Aucune date disponible"}
                        </span>
                      </span>
                      <span className="text-[10px] font-mono text-secondary/50 shrink-0">
                        {absenceDate || ""}
                      </span>
                    </button>

                    {calendarOpen && (
                      <div className="absolute left-0 mt-2 z-50 w-72 rounded-2xl border border-secondary/20 bg-primary shadow-2xl p-3.5 backdrop-blur-xl">
                        <div className="flex items-center justify-between mb-3">
                          <button
                            type="button"
                            disabled={!canGoPrevMonth}
                            onClick={handlePrevMonth}
                            className="w-7 h-7 rounded-lg border border-secondary/15 flex items-center justify-center text-secondary hover:bg-secondary/10 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                            aria-label="Mois précédent"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <span className="text-xs font-extrabold text-secondary capitalize">
                            {FRENCH_MONTHS[calendarMonth.month]} {calendarMonth.year}
                          </span>
                          <button
                            type="button"
                            disabled={!canGoNextMonth}
                            onClick={handleNextMonth}
                            className="w-7 h-7 rounded-lg border border-secondary/15 flex items-center justify-center text-secondary hover:bg-secondary/10 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                            aria-label="Mois suivant"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="grid grid-cols-7 gap-1 text-center mb-1.5">
                          {["Lu", "Ma", "Me", "Je", "Ve", "Sa", "Di"].map((wd) => (
                            <span key={wd} className="text-[10px] font-bold text-secondary/50 py-1">
                              {wd}
                            </span>
                          ))}
                        </div>

                        <div className="grid grid-cols-7 gap-1">
                          {calendarDaysGrid.map((cell, idx) => {
                            if (!cell) {
                              return <div key={`empty-${idx}`} className="h-8" />;
                            }
                            const isSelected = cell.iso === absenceDate;
                            return (
                              <button
                                key={cell.iso}
                                type="button"
                                disabled={!cell.valid}
                                onClick={() => {
                                  setAbsenceDate(cell.iso);
                                  setPasswordError(null);
                                  setCalendarOpen(false);
                                }}
                                className={`h-8 rounded-lg text-[11px] font-semibold transition-all flex items-center justify-center ${isSelected
                                  ? "bg-accent text-white shadow-sm shadow-indigo-500/30 font-bold cursor-pointer"
                                  : cell.valid
                                    ? "bg-accent/10 text-accent hover:bg-accent hover:text-white cursor-pointer font-bold"
                                    : "text-secondary/25 cursor-not-allowed"
                                  }`}
                              >
                                {cell.dayNum}
                              </button>
                            );
                          })}
                        </div>

                        <div className="mt-2.5 pt-2 border-t border-secondary/10 flex items-center justify-between text-[10px] text-secondary/55">
                          <span>Jusqu&apos;à aujourd&apos;hui ({todayIso})</span>
                        </div>
                      </div>
                    )}
                    <p className="text-[10px] text-secondary/50 mt-1">
                      Seuls les {allowedDaysForClasse.join(", ") || "jours planifiés"} passés ou d&apos;aujourd&apos;hui sont cliquables.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-secondary/70 mb-1">
                      Horaire / Séance
                    </label>
                    <select
                      required
                      disabled={availableSeancesForDate.length === 0}
                      value={selectedSeanceId}
                      onChange={(e) => setSelectedSeanceId(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-primary text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-50"
                    >
                      {availableSeancesForDate.length === 0 ? (
                        <option value="">Aucun créneau disponible</option>
                      ) : (
                        availableSeancesForDate.map((s) => {
                          const arrow = formatTimeSlotArrow(s.raw?.heure_debut, s.raw?.heure_fin, s.timeSlot);
                          return (
                            <option key={s.id} value={String(s.id)}>
                              {arrow} · {s.matiere} ({s.salle})
                            </option>
                          );
                        })
                      )}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-secondary/70 mb-1">Motif</label>
                  <input
                    type="text"
                    required
                    disabled={taughtClasses.length === 0}
                    value={absenceMotif}
                    onChange={(e) => setAbsenceMotif(e.target.value)}
                    placeholder="Maladie, Non justifié, Retard..."
                    className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-50"
                  />
                </div>

                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={absenceJustifiee}
                      onChange={(e) => setAbsenceJustifiee(e.target.checked)}
                      className="rounded border-secondary/30 text-accent focus:ring-accent/30 cursor-pointer"
                    />
                    <span className="text-xs text-secondary/70">Absence justifiée</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={actionLoading || taughtClasses.length === 0 || availableSeancesForDate.length === 0}
                  className="w-full h-10 rounded-xl bg-accent text-white text-xs font-semibold hover:opacity-95 shadow-md shadow-indigo-500/25 transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {actionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
                  <span>{actionLoading ? "Enregistrement..." : "Enregistrer l'absence"}</span>
                </button>
              </form>
            </div>
            <div className="lg:col-span-2 lg:order-1 rounded-3xl border border-secondary/15 bg-primary/90 p-5 sm:p-7 shadow-2xl backdrop-blur-xl">
              <div className="mb-5 pb-3 border-b border-secondary/10">
                <h3 className="text-sm font-extrabold text-secondary">Historique des absences enregistrées</h3>
                <p className="text-[11px] text-secondary/50 font-medium mt-1">{absences.length} entrée(s) dans le relevé</p>
              </div>
              {loadingData ? (
                <TableLoadingSkeleton rows={4} cols={5} />
              ) : absences.length === 0 ? (
                <div className="py-8 text-center text-secondary/50 text-xs">
                  Aucune absence enregistrée.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-secondary/10 text-[10px] font-extrabold text-secondary/50 uppercase tracking-wider">
                        <th className="py-3 px-3">Date & Horaire</th>
                        <th className="py-3 px-3">Étudiant</th>
                        <th className="py-3 px-3">Motif</th>
                        <th className="py-3 px-3">Statut</th>
                        <th className="py-3 px-3 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-secondary/10">
                      {absences.map((item) => {
                        const isPending =
                          !item.justifiee &&
                          (item.motif || "").startsWith("[Justification en attente]");
                        return (
                          <tr key={item.id} className="hover:bg-secondary/5 transition-colors">
                            <td className="py-3.5 px-3 font-semibold text-secondary whitespace-nowrap">
                              <div className="inline-flex items-center">
                                <Calendar className="w-3.5 h-3.5 text-accent mr-1.5" />
                                {item.date}
                              </div>
                              {item.creneau && (
                                <div className="text-[10px] text-secondary/65 font-medium flex items-center gap-1 mt-0.5">
                                  <Clock className="w-3 h-3 text-accent/80" />
                                  <span>{item.creneau}</span>
                                </div>
                              )}
                              {(item.classeNom || item.matiereNom) && (
                                <div className="text-[10px] text-secondary/50 mt-0.5">
                                  {[item.classeNom, item.matiereNom].filter(Boolean).join(" · ")}
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-3 font-medium text-secondary">
                              <div>{item.etudiantNom || `ID #${item.etudiantId}`}</div>
                              {item.matricule && (
                                <div className="text-[10px] text-secondary/50 font-mono">{item.matricule}</div>
                              )}
                            </td>
                            <td className="py-3.5 px-3 text-secondary font-medium">{item.motif}</td>
                            <td className="py-3.5 px-3">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${item.justifiee
                                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                                  : isPending
                                    ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25"
                                    : "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20"
                                  }`}
                              >
                                {item.justifiee
                                  ? "Justifiée"
                                  : isPending
                                    ? "En attente"
                                    : "Non justifiée"}
                              </span>
                            </td>
                            <td className="py-3.5 px-3 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {!item.justifiee && (
                                  <button
                                    type="button"
                                    disabled={updatingAbsenceId === item.id}
                                    onClick={() => handleUpdateAbsenceJustification(item, true)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-bold text-[10px] border border-emerald-500/25 transition-colors disabled:opacity-40 cursor-pointer"
                                    title="Marquer comme justifiée"
                                  >
                                    {updatingAbsenceId === item.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <CheckCircle2 className="w-3 h-3" />
                                    )}
                                    <span>Justifier</span>
                                  </button>
                                )}
                                {isPending && (
                                  <button
                                    type="button"
                                    disabled={updatingAbsenceId === item.id}
                                    onClick={() => handleUpdateAbsenceJustification(item, false)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 font-bold text-[10px] border border-rose-500/25 transition-colors disabled:opacity-40 cursor-pointer"
                                    title="Refuser la justification"
                                  >
                                    <span>Refuser</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={deletingAbsenceId === item.id}
                                  onClick={() => handleDeleteAbsence(item.id)}
                                  className="p-1.5 rounded-lg text-secondary/60 hover:text-rose-500 hover:bg-rose-500/5 transition-colors disabled:opacity-40 cursor-pointer"
                                  title="Supprimer l'absence"
                                >
                                  {deletingAbsenceId === item.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500" />
                                  ) : (
                                    <Trash2 className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2B: GÉRER FICHE DES NOTES ================= */}
      {activeTab === "notes" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-secondary/15 bg-primary/90 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-secondary/50 uppercase tracking-wider block">Total Notes</span>
              <span className="text-2xl font-extrabold text-secondary mt-1 block">{teacherNotes.length}</span>
            </div>
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">Moyenne Générale</span>
              <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 block">{moyenneNotes} / 20</span>
            </div>
            <div className="rounded-2xl border border-purple-500/20 bg-purple-500/5 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-purple-600 dark:text-purple-400 uppercase tracking-wider block">Étudiants évalués</span>
              <span className="text-2xl font-extrabold text-purple-600 dark:text-purple-400 mt-1 block">
                {new Set(teacherNotes.map((n) => n.matricule)).size}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 lg:order-1 rounded-3xl border border-secondary/15 bg-primary/90 p-5 sm:p-7 shadow-2xl backdrop-blur-xl overflow-hidden">
              <div className="mb-5 pb-3 border-b border-secondary/10">
                <h3 className="text-sm font-extrabold text-secondary">Fiche récapitulative des notes</h3>
                <p className="text-[11px] text-secondary/50 font-medium mt-1">
                  {teacherNotes.length} note(s) enregistrée(s)
                </p>
              </div>
              {loadingData ? (
                <TableLoadingSkeleton rows={4} cols={6} />
              ) : teacherNotes.length === 0 ? (
                <div className="py-8 text-center text-secondary/50 text-xs">
                  Aucune note enregistrée pour le moment.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-secondary/10 text-[10px] font-extrabold text-secondary/50 uppercase tracking-wider">
                        <th className="py-3 px-3">Étudiant</th>
                        <th className="py-3 px-3">Matricule</th>
                        <th className="py-3 px-3">Matière</th>
                        <th className="py-3 px-3 text-center">Type</th>
                        <th className="py-3 px-3 text-center">Note / 20</th>
                        <th className="py-3 px-3 text-center">Sem.</th>
                        <th className="py-3 px-3 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-secondary/10">
                      {teacherNotes.map((n) => (
                        <tr key={n.id} className="hover:bg-secondary/5 transition-colors">
                          <td className="py-3.5 px-3 font-semibold text-secondary">{n.etudiant}</td>
                          <td className="py-3.5 px-3 text-secondary/70 font-mono text-[11px]">{n.matricule}</td>
                          <td className="py-3.5 px-3 text-secondary font-medium">{n.matiere}</td>
                          <td className="py-3.5 px-3 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${n.typeNote === "Examen"
                                ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20"
                                : n.typeNote === "TP"
                                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                                  : "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                                }`}
                            >
                              {n.typeNote}
                            </span>
                          </td>
                          <td className="py-3.5 px-3 text-center font-bold text-accent">
                            {editingNoteId === n.id ? (
                              <input
                                type="number"
                                min="0"
                                max="20"
                                step="0.25"
                                value={editNoteValeur}
                                onChange={(e) => setEditNoteValeur(e.target.value)}
                                className="w-16 h-8 px-2 rounded-lg border border-accent/40 bg-primary text-xs text-center font-bold text-secondary"
                              />
                            ) : (
                              n.note
                            )}
                          </td>
                          <td className="py-3.5 px-3 text-center">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-secondary/10 text-secondary">
                              {n.semestre}
                            </span>
                          </td>
                          <td className="py-3.5 px-3 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {editingNoteId === n.id ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={actionLoading}
                                    onClick={() => handleSaveEditNote(n.id)}
                                    className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold border border-emerald-500/25"
                                  >
                                    OK
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingNoteId(null)}
                                    className="px-2 py-1 rounded-lg bg-secondary/10 text-secondary/70 text-[10px] font-bold"
                                  >
                                    Annuler
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingNoteId(n.id);
                                      setEditNoteValeur(String(n.note));
                                    }}
                                    className="p-1.5 rounded-lg text-secondary/60 hover:text-indigo-500 hover:bg-indigo-500/10 transition-colors"
                                    title="Modifier la note"
                                  >
                                    <Edit className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingNoteId === n.id}
                                    onClick={() => handleDeleteNote(n.id)}
                                    className="p-1.5 rounded-lg text-secondary/60 hover:text-rose-500 hover:bg-rose-500/10 transition-colors disabled:opacity-40"
                                    title="Supprimer la note"
                                  >
                                    {deletingNoteId === n.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500" />
                                    ) : (
                                      <Trash2 className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="lg:col-span-1 lg:order-2 rounded-3xl border border-secondary/15 bg-primary/90 p-5 sm:p-6 shadow-2xl backdrop-blur-xl h-fit">
              <div className="mb-5 pb-3 border-b border-secondary/10">
                <h3 className="text-sm font-extrabold text-secondary flex items-center gap-2">
                  <Plus className="w-4 h-4 text-accent" /> Saisir une note
                </h3>
                <p className="text-[11px] text-secondary/50 font-medium mt-1">
                  Ajoutez une note pour un étudiant de vos classes
                </p>
              </div>
              <form onSubmit={handleAddNote} className="space-y-3.5">
                {passwordError && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{passwordError}</span>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-secondary/70 mb-1">Classe</label>
                  <select
                    required
                    disabled={taughtClasses.length === 0}
                    value={noteClasse}
                    onChange={(e) => {
                      setNoteClasse(e.target.value);
                      setNoteEtudiantId("");
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent"
                  >
                    {taughtClasses.length === 0 ? (
                      <option value="">Aucune classe assignée</option>
                    ) : (
                      taughtClasses.map((c) => (
                        <option key={c.id} value={c.nom}>
                          {c.nom} ({c.enrolledCount}/{c.effectif} inscrits)
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-secondary/70 mb-1">Étudiant</label>
                  <select
                    required
                    disabled={noteFilteredStudents.length === 0}
                    value={noteEtudiantId}
                    onChange={(e) => setNoteEtudiantId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent"
                  >
                    <option value="">
                      {noteFilteredStudents.length === 0
                        ? "-- Aucun étudiant dans cette classe --"
                        : "-- Choisir un étudiant --"}
                    </option>
                    {noteFilteredStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.prenom} {s.nom} ({s.matricule || "ETU"})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-secondary/70 mb-1">Matière</label>
                  <select
                    required
                    disabled={taughtMatieres.length === 0}
                    value={noteMatiere}
                    onChange={(e) => setNoteMatiere(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent"
                  >
                    {taughtMatieres.length === 0 ? (
                      <option value="">Aucune matière acceptée</option>
                    ) : (
                      taughtMatieres.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-secondary/70 mb-1">Type d&apos;évaluation</label>
                  <div className={`grid gap-2 ${allowedNoteTypes.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
                    {allowedNoteTypes.map((t) => {
                      const alreadyExists =
                        Boolean(noteEtudiantId && noteMatiere.trim()) &&
                        notes.some((n) => {
                          const sameStudent = String(n.etudiantId || "") === String(noteEtudiantId);
                          const sameMat = n.matiere.trim().toLowerCase() === noteMatiere.trim().toLowerCase();
                          const sameSem = (n.semestre || "S1") === currentSemestre;
                          return sameStudent && sameMat && sameSem && n.typeNote === t;
                        });
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setNoteType(t)}
                          className={`h-9 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${noteType === t
                            ? "bg-accent text-white border-accent shadow-sm"
                            : "bg-secondary/5 text-secondary/75 border-secondary/20 hover:bg-secondary/10"
                            }`}
                        >
                          <span>{t}</span>
                          {alreadyExists && (
                            <span className="text-[9px] opacity-80">(Saisie)</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-secondary/70 mb-1">Note (/20)</label>
                  <input
                    type="number"
                    step="0.25"
                    min="0"
                    max="20"
                    required
                    placeholder="14"
                    value={noteValeur}
                    onChange={(e) => setNoteValeur(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent"
                  />
                  <p className="text-[10px] text-secondary/55 mt-1.5">
                    Semestre appliqué automatiquement : <strong className="text-accent">{currentSemestre}</strong>
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={actionLoading || taughtClasses.length === 0 || taughtMatieres.length === 0}
                  className="w-full h-10 rounded-xl bg-accent text-white text-xs font-semibold hover:opacity-95 shadow-md shadow-indigo-500/25 transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {actionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>{actionLoading ? "Enregistrement..." : "Ajouter la note"}</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: MON PROFIL ================= */}
      {activeTab === "profile" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 rounded-3xl border border-secondary/15 bg-primary/90 p-5 sm:p-7 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center justify-between mb-5 pb-3 border-b border-secondary/10">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-accent/15 border border-accent/30 flex items-center justify-center text-accent"><UserIcon className="w-4 h-4" /></div>
                <div>
                  <h3 className="text-sm font-extrabold text-secondary">Fiche Enseignant</h3>
                  <p className="text-[11px] text-secondary/50 font-medium">Informations du compte enseignant</p>
                </div>
              </div>
            </div>

            <form onSubmit={handleUpdateProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-secondary/70 mb-1">Nom</label>
                  <input type="text" required value={nom} onChange={(e) => setNom(e.target.value)} className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-secondary/70 mb-1">Prénom</label>
                  <input type="text" required value={prenom} onChange={(e) => setPrenom(e.target.value)} className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-secondary/70 mb-1">Adresse e-mail</label>
                <input type="email" disabled value={currentUser.email} className="w-full h-10 px-3 rounded-xl border border-secondary/15 bg-secondary/5 text-xs text-secondary/60 font-medium cursor-not-allowed select-none" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-secondary/70 mb-1">Grade</label>
                  <input type="text" required value={grade} onChange={(e) => setGrade(e.target.value)} className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-secondary/70 mb-1">Spécialité</label>
                  <input type="text" required value={specialite} onChange={(e) => setSpecialite(e.target.value)} className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-secondary/70 mb-1">Photo de profil</label>
                <div className="flex items-center gap-3">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageFileChange}
                    className="text-xs text-secondary/70 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-accent file:text-white hover:file:opacity-90 cursor-pointer"
                  />
                  {uploadingImage && (
                    <span className="text-[11px] text-accent animate-pulse font-medium">Téléchargement en cours...</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 pt-3">
                <button type="submit" className="w-full sm:w-auto px-6 h-10 rounded-xl bg-accent text-white text-xs font-semibold hover:opacity-95 shadow-md shadow-indigo-500/25 transition-all cursor-pointer flex items-center justify-center gap-2"><CheckCircle2 className="w-4 h-4" /><span>Enregistrer les informations</span></button>
              </div>
            </form>
          </div>

          <div className="lg:col-span-4 rounded-3xl border border-secondary/15 bg-primary/90 p-5 sm:p-7 shadow-2xl backdrop-blur-xl flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2.5 mb-5 pb-3 border-b border-secondary/10">
                <div className="w-8 h-8 rounded-xl bg-accent/15 border border-accent/30 flex items-center justify-center text-accent"><Camera className="w-4 h-4" /></div>
                <h3 className="text-sm font-extrabold text-secondary">Carte d&apos;Enseignant</h3>
              </div>
              <div className="rounded-2xl border border-secondary/20 bg-secondary/5 p-5 flex flex-col items-center text-center space-y-3">
                <div className="w-20 h-20 rounded-2xl bg-accent/15 border-2 border-accent/30 text-accent flex items-center justify-center font-bold text-2xl shadow-inner overflow-hidden">{photo ? <img src={photo} alt="Avatar" className="w-full h-full object-cover" /> : <span>{prenom?.[0]}{nom?.[0]}</span>}</div>
                <div>
                  <h4 className="text-base font-extrabold text-secondary">{prenom} {nom}</h4>
                  <p className="text-xs text-secondary/60 mt-0.5">{currentUser.email}</p>
                  <p className="text-[11px] text-secondary/60 mt-1">{grade} · {specialite}</p>
                </div>
                <div className="w-full pt-3 border-t border-secondary/15 flex items-center justify-center text-[11px] text-secondary/70"><span>Rôle: <strong>Enseignant</strong></span></div>
              </div>
            </div>
            <div className="mt-4 p-3 rounded-xl bg-accent/10 border border-accent/20 text-[11px] text-secondary/80 flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-accent shrink-0" /><span>Compte vérifié par l&apos;administration.</span></div>
          </div>
        </div>
      )}
    </div>
  );
}
