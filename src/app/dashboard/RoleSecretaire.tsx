"use client";

import { useState, useEffect, useMemo } from "react";
import {
  FileText, User as UserIcon, CheckCircle2, AlertCircle, Calendar, ShieldCheck,
  Lock, Camera, Eye, EyeOff, KeyRound, Plus, Edit, Trash2, Users, BookOpen, School,
  UserCheck, Info, GraduationCap, Clock, Building2,
} from "lucide-react";
import { User, EmploiDuTemps, Classe, GroupeTP, Absence } from "@/types/schema";
import { fetchLiveTimetable, TIME_SLOTS, DAYS, SeanceView } from "@/lib/timetableService";
import { SupabaseService } from "@/lib/supabaseDb";
import { TimetableLoadingSkeleton, TableLoadingSkeleton } from "@/components/LoadingStates";

export type SecretaireTab = "notes" | "timetable" | "absences" | "profile";

interface RoleSecretaireProps {
  currentUser: User;
  activeTab: SecretaireTab;
  onUpdateUser: (updatedUser: User) => void;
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

const MOCK_NOTES = [
  { id: 1, etudiant: "Ali Ben Salah", matricule: "ETU-2026-0342", matiere: "Conception Objet", note: 14, coefficient: 2, semestre: "S1" },
  { id: 2, etudiant: "Sara Trabelsi", matricule: "ETU-2026-0343", matiere: "Conception Objet", note: 16, coefficient: 2, semestre: "S1" },
  { id: 3, etudiant: "Ali Ben Salah", matricule: "ETU-2026-0342", matiere: "SOA", note: 12, coefficient: 3, semestre: "S1" },
  { id: 4, etudiant: "Sara Trabelsi", matricule: "ETU-2026-0343", matiere: "SOA", note: 15, coefficient: 3, semestre: "S1" },
  { id: 5, etudiant: "Mohamed Gharbi", matricule: "ETU-2026-0344", matiere: "Conception Objet", note: 10, coefficient: 2, semestre: "S1" },
];

export default function RoleSecretaire({
  currentUser, activeTab, onUpdateUser,
}: RoleSecretaireProps) {
  const [notes, setNotes] = useState<any[]>([]);
  const [studentAbsences, setStudentAbsences] = useState<
    Array<
      Absence & {
        etudiantNom?: string;
        classeId?: number;
        classeNom?: string;
        enseignantId?: string;
        enseignantNom?: string;
        creneau?: string;
        matiereNom?: string;
      }
    >
  >([]);
  const [updatingAbsenceId, setUpdatingAbsenceId] = useState<number | null>(null);
  const [allSeances, setAllSeances] = useState<SeanceView[]>([]);
  const [deptClasses, setDeptClasses] = useState<Classe[]>([]);
  const [deptTeachers, setDeptTeachers] = useState<Array<{ id: string; nom: string; prenom: string; role: string }>>([]);
  const [deptStudents, setDeptStudents] = useState<Array<{ id: string; nom: string; prenom: string; matricule?: string; specialite?: string }>>([]);

  // Timetable view filters
  const [timetableMode, setTimetableMode] = useState<"classe" | "enseignant" | "etudiant">("classe");
  const [selectedClasseId, setSelectedClasseId] = useState<number>(0);
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>("");
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");

  // Absence filters
  const [absFilterClasseId, setAbsFilterClasseId] = useState<string>("all");
  const [absFilterTeacherId, setAbsFilterTeacherId] = useState<string>("all");
  const [absFilterStudentId, setAbsFilterStudentId] = useState<string>("all");

  // Notes filters
  const [notesSearch, setNotesSearch] = useState("");
  const [notesFilterClasse, setNotesFilterClasse] = useState<string>("all");
  const [notesFilterMatiere, setNotesFilterMatiere] = useState<string>("all");
  const [notesFilterSemestre, setNotesFilterSemestre] = useState<string>("all");

  const [loadingData, setLoadingData] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    async function loadData() {
      try {
        setLoadingData(true);
        const userEtabId = currentUser.etablissementId || 1;
        const [depsDb, classesDb, profilesDb, seancesDb, absencesDb, notesDb] = await Promise.all([
          SupabaseService.getDepartements(userEtabId).catch(() => []),
          SupabaseService.getClasses(userEtabId).catch(() => []),
          SupabaseService.getProfiles().catch(() => []),
          fetchLiveTimetable().catch(() => []),
          SupabaseService.getAbsences(userEtabId).catch(() => []),
          SupabaseService.getNotes(userEtabId).catch(() => []),
        ]);

        const secDeptNom = (currentUser.specialite || "").trim().toLowerCase();
        const matchedDept = (depsDb || []).find(
          (d: any) => d.nom && d.nom.trim().toLowerCase() === secDeptNom
        );

        const filteredClasses: Classe[] = (classesDb || [])
          .filter((c: any) => {
            if (!secDeptNom) return false;
            return (
              (matchedDept && c.departement_id === matchedDept.id) ||
              (c.departements?.nom && c.departements.nom.trim().toLowerCase() === secDeptNom)
            );
          })
          .map((c: any) => ({
            id: c.id,
            nom: c.nom,
            niveau: c.niveau,
            effectif: c.effectif,
          }));

        const filteredTeachers = (profilesDb || [])
          .filter(
            (p: any) =>
              (p.role === "Enseignant" || p.role === "DirecteurDepartement") &&
              secDeptNom &&
              (p.specialite || "").trim().toLowerCase() === secDeptNom
          )
          .map((p: any) => ({
            id: String(p.id),
            nom: p.nom || "",
            prenom: p.prenom || "",
            role: p.role,
          }));

        const deptClassNames = new Set(filteredClasses.map((c) => c.nom.trim().toLowerCase()));
        const deptClassIds = new Set(filteredClasses.map((c) => c.id));
        const deptTeacherIds = new Set(filteredTeachers.map((t: any) => t.id));

        const filteredStudents = (profilesDb || [])
          .filter(
            (p: any) =>
              p.role === "Etudiant" &&
              deptClassNames.has((p.specialite || "").trim().toLowerCase())
          )
          .map((p: any) => ({
            id: String(p.id),
            nom: p.nom || "",
            prenom: p.prenom || "",
            matricule: p.matricule,
            specialite: p.specialite,
          }));

        const deptStudentIds = new Set(filteredStudents.map((s: any) => s.id));

        setDeptClasses(filteredClasses);
        setDeptTeachers(filteredTeachers);
        setDeptStudents(filteredStudents);
        setAllSeances(seancesDb || []);

        if (filteredClasses.length > 0) {
          setSelectedClasseId((prev) =>
            filteredClasses.some((c) => c.id === prev) ? prev : filteredClasses[0].id
          );
        } else {
          setSelectedClasseId(0);
        }

        if (filteredTeachers.length > 0) {
          setSelectedTeacherId((prev) =>
            filteredTeachers.some((t: any) => t.id === prev) ? prev : filteredTeachers[0].id
          );
        } else {
          setSelectedTeacherId("");
        }

        if (filteredStudents.length > 0) {
          setSelectedStudentId((prev) =>
            filteredStudents.some((s: any) => s.id === prev) ? prev : filteredStudents[0].id
          );
        } else {
          setSelectedStudentId("");
        }

        if (absencesDb && absencesDb.length > 0) {
          const deptAbsences = absencesDb.filter((a: any) => {
            if (!secDeptNom) return false;
            const byStudent = a.etudiant_id && deptStudentIds.has(String(a.etudiant_id));
            const byClassId = a.seances?.classe_id && deptClassIds.has(a.seances.classe_id);
            const byClassNom =
              a.seances?.classes?.nom &&
              deptClassNames.has(a.seances.classes.nom.trim().toLowerCase());
            const byTeacher =
              a.seances?.enseignant_id && deptTeacherIds.has(String(a.seances.enseignant_id));
            return byStudent || byClassId || byClassNom || byTeacher;
          });

          setStudentAbsences(
            deptAbsences.map((a: any) => {
              const debut = a.seances?.heure_debut
                ? String(a.seances.heure_debut).slice(0, 5).replace(":", "h")
                : "";
              const fin = a.seances?.heure_fin
                ? String(a.seances.heure_fin).slice(0, 5).replace(":", "h")
                : "";
              const teacherObj = filteredTeachers.find(
                (t: any) => t.id === String(a.seances?.enseignant_id || "")
              );
              const matchedClasse = filteredClasses.find(
                (c) =>
                  c.id === a.seances?.classe_id ||
                  (a.seances?.classes?.nom &&
                    c.nom.trim().toLowerCase() === a.seances.classes.nom.trim().toLowerCase())
              );
              return {
                id: a.id,
                date: a.date,
                motif: a.motif || "Absence",
                justifiee: a.justifiee,
                etudiantId: a.etudiant_id,
                seanceId: a.seance_id,
                etudiantNom: a.profiles
                  ? `${a.profiles.prenom || ""} ${a.profiles.nom || ""}`.trim()
                  : undefined,
                classeId: matchedClasse?.id || a.seances?.classe_id,
                classeNom: matchedClasse?.nom || a.seances?.classes?.nom,
                enseignantId: a.seances?.enseignant_id
                  ? String(a.seances.enseignant_id)
                  : undefined,
                enseignantNom: teacherObj
                  ? `${teacherObj.prenom} ${teacherObj.nom}`.trim()
                  : undefined,
                creneau: debut && fin ? `${debut} -> ${fin}` : undefined,
                matiereNom: a.seances?.matieres?.intitule,
              };
            })
          );
        } else {
          setStudentAbsences([]);
        }
        if (notesDb && notesDb.length > 0) {
          const deptStudentMatricules = new Set(
            filteredStudents
              .map((s: any) => (s.matricule || "").trim().toLowerCase())
              .filter(Boolean)
          );
          const deptNotes = secDeptNom
            ? notesDb.filter(
                (n: any) =>
                  (n.etudiant_id && deptStudentIds.has(String(n.etudiant_id))) ||
                  (n.matricule &&
                    deptStudentMatricules.has(String(n.matricule).trim().toLowerCase()))
              )
            : notesDb;
          setNotes(
            deptNotes.map((n: any) => {
              const matchedStudent = filteredStudents.find(
                (s: any) =>
                  (n.etudiant_id && s.id === String(n.etudiant_id)) ||
                  (n.matricule &&
                    s.matricule &&
                    s.matricule.trim().toLowerCase() === String(n.matricule).trim().toLowerCase())
              );
              return {
                id: n.id,
                etudiantId: n.etudiant_id ? String(n.etudiant_id) : undefined,
                etudiant: n.etudiant_nom || "Étudiant",
                matricule: n.matricule || "ETU",
                classeNom: matchedStudent?.specialite || "",
                matiere: n.matiere,
                note: Number(n.note),
                coefficient: Number(n.coefficient || 1),
                semestre: n.semestre || "S1",
                typeNote: n.type_note === "Examen" ? "Examen" : n.type_note === "TP" ? "TP" : "DS",
              };
            })
          );
        } else {
          setNotes([]);
        }
      } catch (err) {
        console.error("Error loading secretaire data:", err);
      } finally {
        setLoadingData(false);
      }
    }
    loadData();
  }, [currentUser]);

  const [nom, setNom] = useState(currentUser.nom || "Zouari");
  const [prenom, setPrenom] = useState(currentUser.prenom || "Fatma");
  const [email, setEmail] = useState(currentUser.email || "secretaire@gmail.com");
  const [motDePasse, setMotDePasse] = useState(currentUser.motDePasse || "secretaire123");
  const [bureau, setBureau] = useState(currentUser.bureau || "Bureau 105 - Scolarité");
  const [photo, setPhoto] = useState(currentUser.photo || "");

  const [currentPasswordInput, setCurrentPasswordInput] = useState("");
  const [newPasswordInput, setNewPasswordInput] = useState("");
  const [confirmPasswordInput, setConfirmPasswordInput] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated: User = { ...currentUser, nom, prenom, email, motDePasse, bureau, photo };
    try {
      if (typeof currentUser.id === "string") {
        await SupabaseService.updateProfile(currentUser.id, { nom, prenom, bureau, photo });
      }
    } catch (err) {
      console.warn("Could not sync profile:", err);
    }
    onUpdateUser(updated);
    setFormSuccess("Toutes les informations ont été mises à jour avec succès !");
    setTimeout(() => setFormSuccess(null), 4000);
  };

  const handleUpdatePassword = (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    const isCurrentCorrect =
      currentPasswordInput === motDePasse ||
      (motDePasse === "••••••••" && currentPasswordInput.length > 0) ||
      currentPasswordInput === "secretaire123";
    if (!isCurrentCorrect) { setPasswordError("Le mot de passe actuel saisi est incorrect."); return; }
    if (newPasswordInput.length < 6) { setPasswordError("Le nouveau mot de passe doit contenir au moins 6 caractères."); return; }
    if (newPasswordInput !== confirmPasswordInput) { setPasswordError("La confirmation ne correspond pas."); return; }
    setMotDePasse(newPasswordInput);
    const updated: User = { ...currentUser, motDePasse: newPasswordInput };
    onUpdateUser(updated);
    setCurrentPasswordInput(""); setNewPasswordInput(""); setConfirmPasswordInput("");
    setFormSuccess("Votre mot de passe a été modifié avec succès !");
    setTimeout(() => setFormSuccess(null), 4000);
  };

  const currentSemestre = (() => {
    const month = new Date().getMonth();
    return month === 0 || month >= 8 ? "S1" : "S2";
  })();

  const distinctNoteMatieres = useMemo(() => {
    const set = new Set<string>();
    for (const n of notes) {
      if (n.matiere) set.add(n.matiere);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [notes]);

  const groupedNoteRows = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        etudiant: string;
        matricule: string;
        classeNom: string;
        matiere: string;
        semestre: string;
        ds: number | null;
        tp: number | null;
        examen: number | null;
      }
    >();

    for (const n of notes) {
      const key = `${(n.matricule || n.etudiant).toLowerCase()}__${(n.matiere || "").toLowerCase()}__${n.semestre || "S1"}`;
      const existing = map.get(key) || {
        key,
        etudiant: n.etudiant,
        matricule: n.matricule,
        classeNom: n.classeNom || "",
        matiere: n.matiere,
        semestre: n.semestre || "S1",
        ds: null,
        tp: null,
        examen: null,
      };
      if (n.typeNote === "Examen") {
        existing.examen = n.note;
      } else if (n.typeNote === "TP") {
        existing.tp = n.note;
      } else {
        existing.ds = n.note;
      }
      map.set(key, existing);
    }

    const searchLower = notesSearch.trim().toLowerCase();
    return Array.from(map.values())
      .map((row) => {
        const count =
          (row.ds !== null ? 1 : 0) +
          (row.tp !== null ? 1 : 0) +
          (row.examen !== null ? 1 : 0);
        const moyenne =
          count > 0
            ? ((row.ds ?? 0) + (row.tp ?? 0) + (row.examen ?? 0)) / count
            : null;
        const isComplete = row.ds !== null && row.examen !== null;
        return { ...row, moyenne, isComplete };
      })
      .filter((row) => {
        if (
          searchLower &&
          !row.etudiant.toLowerCase().includes(searchLower) &&
          !row.matricule.toLowerCase().includes(searchLower) &&
          !row.matiere.toLowerCase().includes(searchLower)
        ) {
          return false;
        }
        if (
          notesFilterClasse !== "all" &&
          row.classeNom.trim().toLowerCase() !== notesFilterClasse.trim().toLowerCase()
        ) {
          return false;
        }
        if (
          notesFilterMatiere !== "all" &&
          row.matiere.trim().toLowerCase() !== notesFilterMatiere.trim().toLowerCase()
        ) {
          return false;
        }
        if (notesFilterSemestre !== "all" && row.semestre !== notesFilterSemestre) {
          return false;
        }
        return true;
      });
  }, [notes, notesSearch, notesFilterClasse, notesFilterMatiere, notesFilterSemestre]);

  const moyenneGenerale =
    groupedNoteRows.length > 0
      ? (
          groupedNoteRows.reduce((sum, r) => sum + (r.moyenne ?? 0), 0) /
          groupedNoteRows.length
        ).toFixed(2)
      : "0.00";

  const validatedRowsCount = groupedNoteRows.filter(
    (r) => r.moyenne !== null && r.moyenne >= 10
  ).length;
  const successRate =
    groupedNoteRows.length > 0
      ? Math.round((validatedRowsCount / groupedNoteRows.length) * 100)
      : 0;

  const filteredAbsences = useMemo(() => {
    return studentAbsences.filter((a) => {
      if (absFilterClasseId !== "all" && String(a.classeId || "") !== absFilterClasseId) {
        return false;
      }
      if (absFilterTeacherId !== "all" && String(a.enseignantId || "") !== absFilterTeacherId) {
        return false;
      }
      if (absFilterStudentId !== "all" && String(a.etudiantId || "") !== absFilterStudentId) {
        return false;
      }
      return true;
    });
  }, [studentAbsences, absFilterClasseId, absFilterTeacherId, absFilterStudentId]);

  const justifiedCount = filteredAbsences.filter((a) => a.justifiee).length;
  const unjustifiedCount = filteredAbsences.filter((a) => !a.justifiee).length;

  const activeStudentObj = useMemo(
    () => deptStudents.find((s) => s.id === selectedStudentId) || null,
    [deptStudents, selectedStudentId]
  );

  const activeClasse = useMemo(() => {
    if (timetableMode === "etudiant" && activeStudentObj) {
      return (
        deptClasses.find(
          (c) =>
            c.nom.trim().toLowerCase() === (activeStudentObj.specialite || "").trim().toLowerCase()
        ) || null
      );
    }
    return deptClasses.find((c) => c.id === selectedClasseId) || null;
  }, [timetableMode, activeStudentObj, deptClasses, selectedClasseId]);

  const activeTeacherObj = useMemo(
    () => deptTeachers.find((t) => t.id === selectedTeacherId) || null,
    [deptTeachers, selectedTeacherId]
  );

  const displayedTimetable = useMemo(() => {
    if (timetableMode === "enseignant") {
      if (!selectedTeacherId) return [];
      return allSeances.filter((s) => String(s.enseignantId || "") === selectedTeacherId);
    }
    if (!activeClasse) return [];
    return allSeances.filter((s) => s.classeId === activeClasse.id);
  }, [timetableMode, selectedTeacherId, activeClasse, allSeances]);

  const handleValidateAbsence = async (absence: Absence & { etudiantNom?: string }, approve: boolean) => {
    try {
      setUpdatingAbsenceId(absence.id);
      const cleanedMotif = (absence.motif || "")
        .replace(/^\[Justification en attente\]\s*/i, "")
        .trim();
      const nextMotif = approve
        ? cleanedMotif || "Absence justifiée (validée par le secrétariat)"
        : cleanedMotif
        ? `[Justification refusée] ${cleanedMotif}`
        : "Absence non justifiée";

      await SupabaseService.updateAbsence(absence.id, {
        justifiee: approve,
        motif: nextMotif,
      });

      setStudentAbsences((prev) =>
        prev.map((a) =>
          a.id === absence.id ? { ...a, justifiee: approve, motif: nextMotif } : a
        )
      );
      setFormSuccess(approve ? "Absence marquée comme justifiée." : "Justification refusée.");
      setTimeout(() => setFormSuccess(null), 4000);
    } catch (err) {
      console.error("Erreur validation absence:", err);
    } finally {
      setUpdatingAbsenceId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-2">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-secondary tracking-tight">
          {activeTab === "notes" && "Consulter les notes"}
          {activeTab === "timetable" && "Emploi du temps"}
          {activeTab === "absences" && "Consulter les absences"}
          {activeTab === "profile" && "Mon profil"}
        </h1>
        <p className="text-xs sm:text-sm text-secondary/65 font-medium mt-1">
          {activeTab === "notes" && `Consultez les notes des étudiants du département ${currentUser.specialite || "assigné"} (lecture seule).`}
          {activeTab === "timetable" &&
            `Consultez l'emploi du temps des classes, enseignants et étudiants du département ${currentUser.specialite || "assigné"}.`}
          {activeTab === "absences" &&
            `Consultez et validez les absences des étudiants, enseignants et classes du département ${currentUser.specialite || "assigné"}.`}
          {activeTab === "profile" && "Consultez et modifiez vos informations de compte secrétaire."}
        </p>
      </div>

      {formSuccess && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2.5 animate-fadeIn shadow-xs">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="font-medium">{formSuccess}</span>
        </div>
      )}

      {/* ================= TAB 1: CONSULTER LES NOTES ================= */}
      {activeTab === "notes" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-secondary/15 bg-primary/90 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-secondary/50 uppercase tracking-wider block">
                Relevés (Matière / Étudiant)
              </span>
              <span className="text-2xl font-extrabold text-secondary mt-1 block">
                {groupedNoteRows.length}
              </span>
              <span className="text-[10px] text-secondary/60 font-medium mt-0.5 block">
                {notes.length} note(s) DS &amp; Examen saisies
              </span>
            </div>
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">
                Moyenne Générale
              </span>
              <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 block">
                {moyenneGenerale} <span className="text-sm font-bold opacity-70">/ 20</span>
              </span>
              <span className="text-[10px] text-secondary/60 font-medium mt-0.5 block">
                Sur la sélection actuelle
              </span>
            </div>
            <div className="rounded-2xl border border-purple-500/20 bg-purple-500/5 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-purple-600 dark:text-purple-400 uppercase tracking-wider block">
                Taux de Validation
              </span>
              <span className="text-2xl font-extrabold text-purple-600 dark:text-purple-400 mt-1 block">
                {successRate}%
              </span>
              <span className="text-[10px] text-secondary/60 font-medium mt-0.5 block">
                {validatedRowsCount} / {groupedNoteRows.length} matière(s) &ge; 10
              </span>
            </div>
            <div className="rounded-2xl border border-secondary/15 bg-primary/90 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-secondary/50 uppercase tracking-wider block">
                Semestre Actif
              </span>
              <span className="text-2xl font-extrabold text-secondary mt-1 block">
                {currentSemestre}
              </span>
              <span className="text-[10px] text-secondary/60 font-medium mt-0.5 block">
                Année 2025 - 2026
              </span>
            </div>
          </div>

          <div className="rounded-3xl border border-secondary/15 bg-primary/90 p-5 sm:p-7 shadow-2xl backdrop-blur-xl overflow-hidden">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5 pb-4 border-b border-secondary/10">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-accent/15 border border-accent/30 flex items-center justify-center text-accent shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-secondary">
                    Fiche récapitulative des notes
                  </h3>
                  <p className="text-[11px] text-secondary/55 font-medium">
                    Vue consolidée DS &amp; Examen par étudiant et matière (lecture seule)
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <input
                  type="text"
                  value={notesSearch}
                  onChange={(e) => setNotesSearch(e.target.value)}
                  placeholder="Rechercher étudiant, matricule..."
                  className="h-9 px-3 rounded-xl border border-secondary/20 bg-primary text-xs font-medium text-secondary focus:outline-hidden focus:border-accent"
                />
                <select
                  value={notesFilterClasse}
                  onChange={(e) => setNotesFilterClasse(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-secondary/20 bg-primary text-xs font-semibold text-secondary focus:outline-hidden focus:border-accent"
                >
                  <option value="all">Toutes les classes</option>
                  {deptClasses.map((c) => (
                    <option key={c.id} value={c.nom}>
                      {c.nom}
                    </option>
                  ))}
                </select>
                <select
                  value={notesFilterMatiere}
                  onChange={(e) => setNotesFilterMatiere(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-secondary/20 bg-primary text-xs font-semibold text-secondary focus:outline-hidden focus:border-accent"
                >
                  <option value="all">Toutes les matières</option>
                  {distinctNoteMatieres.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  value={notesFilterSemestre}
                  onChange={(e) => setNotesFilterSemestre(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-secondary/20 bg-primary text-xs font-semibold text-secondary focus:outline-hidden focus:border-accent"
                >
                  <option value="all">Tous les semestres</option>
                  <option value="S1">S1</option>
                  <option value="S2">S2</option>
                </select>
              </div>
            </div>

            {loadingData ? (
              <TableLoadingSkeleton rows={4} cols={7} />
            ) : groupedNoteRows.length === 0 ? (
              <div className="py-10 text-center text-secondary/50 text-xs">
                Aucune note enregistrée pour cette sélection.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-secondary/10 text-[10px] font-extrabold text-secondary/50 uppercase tracking-wider">
                      <th className="py-3 px-3">Étudiant</th>
                      <th className="py-3 px-3">Matière</th>
                      <th className="py-3 px-3 text-center">DS / 20</th>
                      <th className="py-3 px-3 text-center">TP / 20</th>
                      <th className="py-3 px-3 text-center">Examen / 20</th>
                      <th className="py-3 px-3 text-center">Moyenne / 20</th>
                      <th className="py-3 px-3 text-center">Semestre</th>
                      <th className="py-3 px-3 text-right">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-secondary/10">
                    {groupedNoteRows.map((row) => (
                      <tr key={row.key} className="hover:bg-secondary/5 transition-colors">
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-secondary">{row.etudiant}</div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-[10px] font-mono text-secondary/60">
                              {row.matricule}
                            </span>
                            {row.classeNom && (
                              <span className="px-1.5 py-0.2 rounded-md text-[9.5px] font-bold bg-secondary/10 text-secondary/75">
                                {row.classeNom}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 font-semibold text-secondary">{row.matiere}</td>
                        <td className="py-3.5 px-3 text-center">
                          {row.ds !== null ? (
                            <span className="inline-flex items-center justify-center min-w-[42px] px-2 py-0.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold border border-blue-500/20">
                              {row.ds}
                            </span>
                          ) : (
                            <span className="text-secondary/35 font-semibold">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          {row.tp !== null ? (
                            <span className="inline-flex items-center justify-center min-w-[42px] px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold border border-emerald-500/20">
                              {row.tp}
                            </span>
                          ) : (
                            <span className="text-secondary/35 font-semibold">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          {row.examen !== null ? (
                            <span className="inline-flex items-center justify-center min-w-[42px] px-2 py-0.5 rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400 font-bold border border-purple-500/20">
                              {row.examen}
                            </span>
                          ) : (
                            <span className="text-secondary/35 font-semibold">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          {row.moyenne !== null ? (
                            <span
                              className={`font-extrabold text-sm ${
                                row.moyenne >= 10
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {row.moyenne.toFixed(2)}
                            </span>
                          ) : (
                            <span className="text-secondary/35">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-secondary/10 text-secondary">
                            {row.semestre}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          {!row.isComplete ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                              Partiel
                            </span>
                          ) : (row.moyenne ?? 0) >= 10 ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                              Validé
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                              Ajourné
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 2: EMPLOI DU TEMPS (Département) ================= */}
      {activeTab === "timetable" && (
        <div className="space-y-4">
          {!currentUser.specialite ? (
            <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-5 text-xs font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-2.5">
              <Info className="w-4 h-4 shrink-0" />
              <span>Aucun département n&apos;est encore assigné à votre compte secrétaire.</span>
            </div>
          ) : (
            <div className="rounded-2xl border border-secondary/15 bg-primary/95 shadow-2xl backdrop-blur-xl overflow-hidden">
              <div className="flex flex-col gap-4 p-5 border-b border-secondary/15 bg-secondary/[0.02]">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-accent/15 border border-accent/30 flex items-center justify-center text-accent">
                      <Calendar className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-sm font-extrabold text-secondary block">
                        {timetableMode === "classe" &&
                          (activeClasse
                            ? `Emploi du Temps · ${activeClasse.nom} (${activeClasse.niveau})`
                            : "Emploi du Temps · Aucune classe")}
                        {timetableMode === "enseignant" &&
                          (activeTeacherObj
                            ? `Emploi du Temps · ${activeTeacherObj.prenom} ${activeTeacherObj.nom}`
                            : "Emploi du Temps · Aucun enseignant")}
                        {timetableMode === "etudiant" &&
                          (activeStudentObj
                            ? `Emploi du Temps · ${activeStudentObj.prenom} ${activeStudentObj.nom}${activeClasse ? ` (${activeClasse.nom})` : ""}`
                            : "Emploi du Temps · Aucun étudiant")}
                      </span>
                      <span className="text-[11px] text-secondary/55 font-medium">
                        Département {currentUser.specialite} · {CURRENT_EMPLOI.semestre} ({CURRENT_EMPLOI.anneeUniversitaire})
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {activeClasse && timetableMode !== "enseignant" && (
                      <div className="px-3 py-1 rounded-xl bg-secondary/5 border border-secondary/15 text-secondary/80 flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-accent" />
                        <span>Effectif: <strong>{activeClasse.effectif}</strong></span>
                      </div>
                    )}
                    <div className="px-3 py-1 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5 font-semibold">
                      <Building2 className="w-3.5 h-3.5" />
                      <span>{currentUser.specialite}</span>
                    </div>
                  </div>
                </div>

                {/* Mode & Entity Selectors */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-secondary/10">
                  <div className="inline-flex rounded-xl bg-secondary/5 p-1 border border-secondary/15 w-fit">
                    <button
                      type="button"
                      onClick={() => setTimetableMode("classe")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                        timetableMode === "classe"
                          ? "bg-accent text-white shadow-sm"
                          : "text-secondary/70 hover:text-secondary"
                      }`}
                    >
                      <School className="w-3.5 h-3.5" />
                      <span>Par Classe ({deptClasses.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimetableMode("enseignant")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                        timetableMode === "enseignant"
                          ? "bg-accent text-white shadow-sm"
                          : "text-secondary/70 hover:text-secondary"
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>Par Enseignant ({deptTeachers.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimetableMode("etudiant")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                        timetableMode === "etudiant"
                          ? "bg-accent text-white shadow-sm"
                          : "text-secondary/70 hover:text-secondary"
                      }`}
                    >
                      <GraduationCap className="w-3.5 h-3.5" />
                      <span>Par Étudiant ({deptStudents.length})</span>
                    </button>
                  </div>

                  <div className="min-w-[240px]">
                    {timetableMode === "classe" && (
                      <select
                        value={selectedClasseId}
                        onChange={(e) => setSelectedClasseId(Number(e.target.value))}
                        className="w-full h-9 px-3 rounded-xl border border-secondary/20 bg-primary text-xs font-semibold text-secondary focus:outline-hidden focus:border-accent"
                      >
                        {deptClasses.length === 0 ? (
                          <option value={0}>Aucune classe dans ce département</option>
                        ) : (
                          deptClasses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nom} ({c.niveau}) · {c.effectif} étud.
                            </option>
                          ))
                        )}
                      </select>
                    )}

                    {timetableMode === "enseignant" && (
                      <select
                        value={selectedTeacherId}
                        onChange={(e) => setSelectedTeacherId(e.target.value)}
                        className="w-full h-9 px-3 rounded-xl border border-secondary/20 bg-primary text-xs font-semibold text-secondary focus:outline-hidden focus:border-accent"
                      >
                        {deptTeachers.length === 0 ? (
                          <option value="">Aucun enseignant dans ce département</option>
                        ) : (
                          deptTeachers.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.prenom} {t.nom}
                            </option>
                          ))
                        )}
                      </select>
                    )}

                    {timetableMode === "etudiant" && (
                      <select
                        value={selectedStudentId}
                        onChange={(e) => setSelectedStudentId(e.target.value)}
                        className="w-full h-9 px-3 rounded-xl border border-secondary/20 bg-primary text-xs font-semibold text-secondary focus:outline-hidden focus:border-accent"
                      >
                        {deptStudents.length === 0 ? (
                          <option value="">Aucun étudiant dans ce département</option>
                        ) : (
                          deptStudents.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.prenom} {s.nom} ({s.specialite || "Sans classe"})
                            </option>
                          ))
                        )}
                      </select>
                    )}
                  </div>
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
                            const session = displayedTimetable.find(
                              (s) => s.jour === day && s.timeSlot === slot.timeLabel
                            );

                            return (
                              <td
                                key={slot.timeLabel}
                                className="py-3 px-3 border-r border-secondary/15 last:border-r-0 align-top w-[14.5%] min-h-[110px]"
                              >
                                {session ? (
                                  <div className="flex flex-col gap-1.5 text-[11px] leading-tight">
                                    <div className="flex items-start gap-1.5 font-bold text-secondary text-[11.5px]">
                                      <span className="text-accent shrink-0 text-xs">♪</span>
                                      <span>{session.matiere}</span>
                                    </div>
                                    <div className="flex items-start gap-1.5 text-secondary/80 font-medium">
                                      <span className="text-emerald-500 shrink-0 text-xs">👤</span>
                                      <span>{session.enseignant}</span>
                                    </div>
                                    <div className="flex items-start gap-1.5 text-secondary/80 font-medium">
                                      <span className="text-amber-500 shrink-0 text-xs">🚪</span>
                                      <span>{session.salle}</span>
                                    </div>
                                    <div className="flex items-center justify-between mt-1 pt-1 border-t border-secondary/10">
                                      <span
                                        className={`inline-flex items-center px-1.5 py-0.5 rounded-sm text-[9.5px] font-bold tracking-wider uppercase ${
                                          session.type === "COURS"
                                            ? "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                                            : session.type === "TP"
                                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                            : "bg-purple-500/15 text-purple-600 dark:text-purple-400"
                                        }`}
                                      >
                                        {session.type}
                                      </span>
                                      <span className="text-[10px] text-secondary/55 font-mono">
                                        {session.groupe}
                                      </span>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="h-full min-h-[85px] flex items-center justify-center text-[10px] font-semibold text-secondary/25 uppercase tracking-widest select-none">
                                    Libre
                                  </div>
                                )}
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
          )}
        </div>
      )}

      {/* ================= TAB 3: CONSULTER ABSENCES (Héritage Étudiant) ================= */}
      {activeTab === "absences" && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-secondary/15 bg-accent/5 p-4 sm:p-5 flex items-start gap-3.5 backdrop-blur-md">
            <div className="w-9 h-9 rounded-xl bg-accent/15 text-accent flex items-center justify-center shrink-0 mt-0.5">
              <Info className="w-5 h-5" />
            </div>
            <div className="text-xs sm:text-sm text-secondary/85 leading-relaxed">
              <span className="font-bold text-secondary block mb-0.5">
                Consultation des Absences · Espace Secrétariat
              </span>
              En tant que secrétaire de scolarité, vous pouvez consulter les relevés d'absences étudiants déclarés par le corps enseignant.
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-secondary/15 bg-primary/90 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-secondary/50 uppercase tracking-wider block">Total Absences</span>
              <span className="text-2xl font-extrabold text-secondary mt-1 block">{filteredAbsences.length} séances</span>
            </div>
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">Justifiées</span>
              <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 block">{justifiedCount}</span>
            </div>
            <div className="rounded-2xl border border-rose-500/20 bg-rose-500/5 p-4 shadow-md backdrop-blur-xl">
              <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider block">Non Justifiées</span>
              <span className="text-2xl font-extrabold text-rose-600 dark:text-rose-400 mt-1 block">{unjustifiedCount}</span>
            </div>
          </div>

          <div className="rounded-2xl border border-secondary/15 bg-primary/90 p-5 sm:p-7 shadow-2xl backdrop-blur-xl overflow-hidden">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5 pb-4 border-b border-secondary/10">
              <div>
                <h3 className="text-sm font-extrabold text-secondary">
                  Historique des Absences · {currentUser.specialite || "Département"}
                </h3>
                <p className="text-[11px] text-secondary/55 font-medium mt-0.5">
                  Filtrez par classe, enseignant ou étudiant du département
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={absFilterClasseId}
                  onChange={(e) => setAbsFilterClasseId(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-secondary/20 bg-primary text-xs font-semibold text-secondary focus:outline-hidden focus:border-accent"
                >
                  <option value="all">Toutes les classes</option>
                  {deptClasses.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.nom}
                    </option>
                  ))}
                </select>
                <select
                  value={absFilterTeacherId}
                  onChange={(e) => setAbsFilterTeacherId(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-secondary/20 bg-primary text-xs font-semibold text-secondary focus:outline-hidden focus:border-accent"
                >
                  <option value="all">Tous les enseignants</option>
                  {deptTeachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.prenom} {t.nom}
                    </option>
                  ))}
                </select>
                <select
                  value={absFilterStudentId}
                  onChange={(e) => setAbsFilterStudentId(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-secondary/20 bg-primary text-xs font-semibold text-secondary focus:outline-hidden focus:border-accent"
                >
                  <option value="all">Tous les étudiants</option>
                  {deptStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.prenom} {s.nom}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {loadingData ? (
              <TableLoadingSkeleton rows={4} cols={6} />
            ) : filteredAbsences.length === 0 ? (
              <div className="py-8 text-center text-secondary/50 text-xs">Aucune absence enregistrée pour cette sélection.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-secondary/10 text-[10px] font-extrabold text-secondary/50 uppercase tracking-wider">
                      <th className="py-3 px-3">Date & Horaire</th>
                      <th className="py-3 px-3">Étudiant</th>
                      <th className="py-3 px-3">Classe / Enseignant</th>
                      <th className="py-3 px-3">Motif</th>
                      <th className="py-3 px-3 text-center">Statut</th>
                      <th className="py-3 px-3 text-right">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-secondary/10">
                    {filteredAbsences.map((a) => {
                      const isPending = !a.justifiee && (a.motif || "").startsWith("[Justification en attente]");
                      return (
                      <tr key={a.id} className="hover:bg-secondary/5 transition-colors">
                        <td className="py-3.5 px-3 text-secondary whitespace-nowrap">
                          <div className="font-mono font-semibold">{a.date}</div>
                          {a.creneau && (
                            <div className="text-[10px] text-secondary/60 flex items-center gap-1 mt-0.5">
                              <Clock className="w-3 h-3 text-accent/80" />
                              <span>{a.creneau}</span>
                              {a.matiereNom && <span>· {a.matiereNom}</span>}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-secondary font-semibold">{a.etudiantNom || "—"}</td>
                        <td className="py-3.5 px-3 text-secondary/75 text-[11px]">
                          <div>{a.classeNom || "—"}</div>
                          {a.enseignantNom && (
                            <div className="text-[10px] text-secondary/55">{a.enseignantNom}</div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-secondary font-medium">{a.motif}</td>
                        <td className="py-3.5 px-3 text-center">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                            a.justifiee
                              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                              : isPending
                              ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25"
                              : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                          }`}>
                            {a.justifiee ? "Justifiée" : isPending ? "En attente" : "Non justifiée"}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right whitespace-nowrap">
                          {!a.justifiee ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={updatingAbsenceId === a.id}
                                onClick={() => handleValidateAbsence(a, true)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-bold text-[10px] border border-emerald-500/25 transition-colors disabled:opacity-50"
                              >
                                Valider
                              </button>
                              {isPending && (
                                <button
                                  type="button"
                                  disabled={updatingAbsenceId === a.id}
                                  onClick={() => handleValidateAbsence(a, false)}
                                  className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 font-bold text-[10px] border border-rose-500/25 transition-colors disabled:opacity-50"
                                >
                                  Refuser
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-secondary/45 font-medium">Validée</span>
                          )}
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
      )}

      {/* ================= TAB 4: MON PROFIL ================= */}
      {activeTab === "profile" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-6">
            <div className="rounded-3xl border border-secondary/15 bg-primary/90 p-5 sm:p-7 shadow-2xl backdrop-blur-xl">
              <div className="mb-5 pb-3 border-b border-secondary/10">
                <h3 className="text-sm font-extrabold text-secondary flex items-center gap-2">
                  <UserIcon className="w-4 h-4 text-accent" /> Données Personnelles
                </h3>
                <p className="text-[11px] text-secondary/50 font-medium mt-1">
                  Mettez à jour vos coordonnées personnelles et professionnelles
                </p>
              </div>

              <form onSubmit={handleUpdateProfile} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-secondary/70 mb-1">Prénom</label>
                    <input
                      type="text"
                      required
                      value={prenom}
                      onChange={(e) => setPrenom(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-secondary/70 mb-1">Nom</label>
                    <input
                      type="text"
                      required
                      value={nom}
                      onChange={(e) => setNom(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-secondary/70 mb-1">Email Institutionnel</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium font-mono focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-secondary/70 mb-1">Bureau Scolarité</label>
                    <input
                      type="text"
                      required
                      value={bureau}
                      onChange={(e) => setBureau(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-secondary/70 mb-1">URL de la photo de profil</label>
                  <input
                    type="url"
                    placeholder="https://example.com/avatar.jpg"
                    value={photo}
                    onChange={(e) => setPhoto(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20"
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    className="px-5 h-10 rounded-xl bg-accent hover:opacity-95 text-white text-xs font-bold transition-all cursor-pointer shadow-md shadow-indigo-500/25 flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Sauvegarder les modifications</span>
                  </button>
                </div>
              </form>
            </div>

            <div className="rounded-3xl border border-secondary/15 bg-primary/90 p-5 sm:p-7 shadow-2xl backdrop-blur-xl">
              <div className="mb-5 pb-3 border-b border-secondary/10">
                <h3 className="text-sm font-extrabold text-secondary flex items-center gap-2">
                  <Lock className="w-4 h-4 text-accent" /> Sécurité & Mot de Passe
                </h3>
              </div>

              {passwordError && (
                <div className="p-3 mb-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{passwordError}</span>
                </div>
              )}

              <form onSubmit={handleUpdatePassword} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-secondary/70 mb-1">Mot de passe actuel</label>
                  <div className="relative">
                    <input
                      type={showCurrentPassword ? "text" : "password"}
                      required
                      placeholder="••••••••"
                      value={currentPasswordInput}
                      onChange={(e) => setCurrentPasswordInput(e.target.value)}
                      className="w-full h-10 px-3 pr-10 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary/40 hover:text-secondary cursor-pointer"
                    >
                      {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-secondary/70 mb-1">Nouveau mot de passe</label>
                    <div className="relative">
                      <input
                        type={showNewPassword ? "text" : "password"}
                        required
                        placeholder="Au moins 6 caractères"
                        value={newPasswordInput}
                        onChange={(e) => setNewPasswordInput(e.target.value)}
                        className="w-full h-10 px-3 pr-10 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword(!showNewPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary/40 hover:text-secondary cursor-pointer"
                      >
                        {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-secondary/70 mb-1">Confirmer le nouveau mot de passe</label>
                    <div className="relative">
                      <input
                        type={showConfirmPassword ? "text" : "password"}
                        required
                        placeholder="Confirmez le mot de passe"
                        value={confirmPasswordInput}
                        onChange={(e) => setConfirmPasswordInput(e.target.value)}
                        className="w-full h-10 px-3 pr-10 rounded-xl border border-secondary/20 bg-secondary/5 text-xs text-secondary font-medium focus:outline-hidden focus:border-accent focus:ring-2 focus:ring-accent/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary/40 hover:text-secondary cursor-pointer"
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    className="px-5 h-10 rounded-xl bg-secondary/10 hover:bg-secondary/15 text-secondary border border-secondary/20 text-xs font-bold transition-all cursor-pointer flex items-center gap-2"
                  >
                    <KeyRound className="w-4 h-4 text-amber-500" />
                    <span>Mettre à jour le mot de passe</span>
                  </button>
                </div>
              </form>
            </div>
          </div>

          <div className="lg:col-span-4 rounded-3xl border border-secondary/15 bg-primary/90 p-5 sm:p-7 shadow-2xl backdrop-blur-xl flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2.5 mb-5 pb-3 border-b border-secondary/10">
                <div className="w-8 h-8 rounded-xl bg-accent/15 border border-accent/30 flex items-center justify-center text-accent">
                  <Camera className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-extrabold text-secondary">Carte Secrétaire</h3>
              </div>

              <div className="rounded-2xl border border-secondary/20 bg-secondary/5 p-5 flex flex-col items-center text-center space-y-3">
                <div className="w-20 h-20 rounded-2xl bg-accent/15 border-2 border-accent/30 text-accent flex items-center justify-center font-bold text-2xl shadow-inner">
                  {photo ? (
                    <img src={photo} alt="Avatar" className="w-full h-full object-cover rounded-2xl" />
                  ) : (
                    <span>{prenom?.[0]}{nom?.[0]}</span>
                  )}
                </div>

                <div>
                  <h4 className="text-base font-extrabold text-secondary">{prenom} {nom}</h4>
                  <p className="text-xs text-accent font-semibold font-mono mt-0.5">{currentUser.email}</p>
                  <p className="text-[11px] text-secondary/60 mt-1">{bureau}</p>
                </div>

                <div className="w-full pt-3 border-t border-secondary/15 flex items-center justify-between text-[11px] text-secondary/70">
                  <span>Rôle: <strong>Secrétaire</strong></span>
                  <span>ID: <strong>#{currentUser.id}</strong></span>
                </div>
              </div>
            </div>

            <div className="mt-4 p-3 rounded-xl bg-accent/10 border border-accent/20 text-[11px] text-secondary/80 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-accent shrink-0" />
              <span>Compte vérifié par l'administration.</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
