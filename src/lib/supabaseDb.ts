import { createClient } from "@/lib/supabase/client";

// Helpers for multi-tenant tagging in text columns
export function extractEtablissementTag(str?: string | null): number | null {
  if (!str) return null;
  const match = str.match(/\[etab:(\d+)\]/);
  return match ? parseInt(match[1], 10) : null;
}

export function cleanEtablissementTag(str?: string | null): string {
  if (!str) return "";
  return str.replace(/\s*\[etab:\d+\]/, "").trim();
}

export function attachEtablissementTag(str: string | undefined | null, etabId?: number | null): string {
  const base = cleanEtablissementTag(str);
  if (!etabId) return base;
  return base ? `${base} [etab:${etabId}]` : `[etab:${etabId}]`;
}

export const SupabaseService = {
  // ===================== INSTITUTS / ÉTABLISSEMENTS =====================
  async getInstituts() {
    const supabase = createClient();
    const { data, error } = await supabase.from("instituts").select("*").order("id");
    if (error) {
      console.warn("Notice: Table 'instituts' inaccessible:", error.message);
      return [];
    }
    return data || [];
  },

  async getInstitutByDirecteur(directeurId: string) {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("instituts")
      .select("*")
      .eq("directeur_id", directeurId)
      .limit(1);
    if (error || !data || data.length === 0) return null;
    return data[0];
  },

  async getInstitutById(id: number) {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("instituts")
      .select("*")
      .eq("id", id)
      .limit(1);
    if (error || !data || data.length === 0) return null;
    return data[0];
  },

  // ===================== PROFILES =====================
  async getProfiles() {
    const supabase = createClient();
    const { data, error } = await supabase.from("profiles").select("*");
    if (error) throw error;
    return (data || []).map((p: any) => ({
      ...p,
      etablissement_id: extractEtablissementTag(p.specialite) || 1,
      specialite: cleanEtablissementTag(p.specialite),
    }));
  },

  async createUser(item: {
    email: string;
    password?: string;
    nom: string;
    prenom: string;
    role: string;
    matricule?: string;
    grade?: string;
    specialite?: string;
    bureau?: string;
    etablissement_id?: number | null;
  }) {
    const supabase = createClient();
    const cleanEmail = item.email.trim().toLowerCase();
    const taggedSpecialite = attachEtablissementTag(item.specialite, item.etablissement_id);

    // 1. PRIMARY: Standard Supabase Auth signUp creates fully valid auth.users + auth.identities
    try {
      const { data: authData, error: authErr } = await supabase.auth.signUp({
        email: cleanEmail,
        password: item.password || "UniPlan2026!",
        options: {
          data: {
            nom: item.nom.trim(),
            prenom: item.prenom.trim(),
            role: item.role,
            matricule: item.matricule || null,
            grade: item.grade || null,
            specialite: taggedSpecialite || null,
            bureau: item.bureau || null,
          },
        },
      });

      if (!authErr && authData?.user) {
        return {
          id: authData.user.id,
          nom: item.nom.trim(),
          prenom: item.prenom.trim(),
          email: cleanEmail,
          role: item.role,
        };
      }

      if (authErr && (authErr.message.includes("already registered") || authErr.message.includes("already exists"))) {
        throw new Error("Cet utilisateur existe déjà.");
      }
    } catch (e: any) {
      if (e?.message && (e.message.includes("existe déjà") || e.message.includes("already exists") || e.message.includes("already registered"))) {
        throw e;
      }
    }

    // 2. FALLBACK: RPC function (if available and handles identities)
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc("create_new_user", {
        p_email: cleanEmail,
        p_password: item.password || "UniPlan2026!",
        p_nom: item.nom.trim(),
        p_prenom: item.prenom.trim(),
        p_role: item.role,
        p_matricule: item.matricule || null,
        p_grade: item.grade || null,
        p_specialite: taggedSpecialite || null,
        p_bureau: item.bureau || null,
      });

      if (!rpcErr && rpcData) {
        return rpcData;
      }

      if (rpcErr && rpcErr.message && !rpcErr.message.includes("function") && !rpcErr.message.includes("does not exist")) {
        throw new Error(rpcErr.message);
      }
    } catch (e: any) {
      if (e?.message && (e.message.includes("existe déjà") || e.message.includes("already exists"))) {
        throw e;
      }
    }

    // 3. Last fallback: direct insert into public.profiles
    const id = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `usr-${Date.now()}`;
    const { data, error } = await supabase
      .from("profiles")
      .insert([
        {
          id,
          email: cleanEmail,
          nom: item.nom.trim(),
          prenom: item.prenom.trim(),
          role: item.role,
          matricule: item.matricule || null,
          grade: item.grade || null,
          specialite: taggedSpecialite || null,
          bureau: item.bureau || null,
        },
      ])
      .select()
      .single();

    if (error) {
      if (error.code === "42501") {
        throw new Error("Impossible d'insérer le profil (RLS activée sur 'profiles').");
      }
      throw new Error(error.message || "Erreur lors de l'enregistrement du profil.");
    }

    return data;
  },

  async deleteUser(id: string) {
    const supabase = createClient();
    const { error } = await supabase.from("profiles").delete().eq("id", id);
    if (error) throw error;
  },

  async updateProfile(id: string, updates: any) {
    const supabase = createClient();
    const payload = { ...updates };

    // If updating specialite, preserve the existing [etab:X] tag unless explicit
    if (payload.specialite !== undefined) {
      const explicitEtab = extractEtablissementTag(payload.specialite) || updates.etablissement_id;
      if (!explicitEtab) {
        // Fetch current profile specialite to retain its etablissement tag
        const { data: currentProfile } = await supabase
          .from("profiles")
          .select("specialite")
          .eq("id", id)
          .maybeSingle();
        const currentEtab = currentProfile?.specialite
          ? extractEtablissementTag(currentProfile.specialite)
          : null;
        if (currentEtab) {
          payload.specialite = attachEtablissementTag(payload.specialite, currentEtab);
        }
      } else {
        payload.specialite = attachEtablissementTag(payload.specialite, explicitEtab);
      }
    }
    delete payload.etablissement_id;

    const { data, error } = await supabase
      .from("profiles")
      .update(payload)
      .eq("id", id)
      .select();

    if (error) throw error;
    if (!data || data.length === 0) {
      throw new Error("Mise à jour impossible : permissions insuffisantes (RLS) ou profil introuvable.");
    }
    return {
      ...data[0],
      etablissement_id: extractEtablissementTag(data[0].specialite) || 1,
      specialite: cleanEtablissementTag(data[0].specialite),
    };
  },

  // ===================== DÉPARTEMENTS =====================
  async getDepartements(etablissementId?: number | null) {
    const supabase = createClient();
    const { data, error } = await supabase.from("departements").select("*").order("nom");
    if (error) throw error;
    const all = (data || []).map((d: any) => ({
      ...d,
      etablissement_id: extractEtablissementTag(d.code) || 1,
      code: cleanEtablissementTag(d.code),
    }));
    if (etablissementId) {
      return all.filter((d: any) => d.etablissement_id === etablissementId);
    }
    return all;
  },

  async createDepartement(item: { nom: string; code: string; etablissement_id?: number | null }) {
    const supabase = createClient();
    const payload = {
      nom: item.nom,
      code: attachEtablissementTag(item.code, item.etablissement_id),
    };
    const { data, error } = await supabase.from("departements").insert([payload]).select().single();
    if (error) throw error;
    return {
      ...data,
      etablissement_id: item.etablissement_id || 1,
      code: cleanEtablissementTag(data.code),
    };
  },

  async updateDepartement(id: number, updates: { nom?: string; code?: string; etablissement_id?: number | null }) {
    const supabase = createClient();
    const payload: any = {};
    if (updates.nom !== undefined) payload.nom = updates.nom;
    if (updates.code !== undefined) {
      payload.code = attachEtablissementTag(updates.code, updates.etablissement_id);
    }
    const { data, error } = await supabase
      .from("departements")
      .update(payload)
      .eq("id", id)
      .select();
    if (error) throw error;
    const res = data && data.length > 0 ? data[0] : payload;
    return {
      ...res,
      id,
      etablissement_id: updates.etablissement_id || (res.code ? extractEtablissementTag(res.code) : 1),
      code: cleanEtablissementTag(res.code || updates.code || ""),
    };
  },

  async deleteDepartement(id: number) {
    const supabase = createClient();
    // 1. Unlink any classes referencing this department to prevent foreign key errors
    await supabase.from("classes").update({ departement_id: null }).eq("departement_id", id);
    // 2. Delete the department
    const { error } = await supabase.from("departements").delete().eq("id", id);
    if (error) throw error;
  },

  // ===================== CLASSES =====================
  async getClasses(etablissementId?: number | null) {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("classes")
      .select("*, departements(id, nom, code)")
      .order("nom");
    if (error) throw error;
    const all = (data || []).map((c: any) => {
      const deptEtab = c.departements?.code ? extractEtablissementTag(c.departements.code) : null;
      const classEtab = extractEtablissementTag(c.nom) || deptEtab || 1;
      return {
        ...c,
        etablissement_id: classEtab,
        nom: cleanEtablissementTag(c.nom),
        departements: c.departements
          ? {
              ...c.departements,
              code: cleanEtablissementTag(c.departements.code),
            }
          : null,
      };
    });
    if (etablissementId) {
      return all.filter((c: any) => c.etablissement_id === etablissementId);
    }
    return all;
  },

  async createClasse(item: { nom: string; niveau: string; effectif: number; departement_id?: number; etablissement_id?: number | null }) {
    const supabase = createClient();
    // Resolve next available ID to prevent 'classes_pkey' sequence collision
    const { data: maxIdRow } = await supabase
      .from("classes")
      .select("id")
      .order("id", { ascending: false })
      .limit(1);
    const nextId = (maxIdRow && maxIdRow[0]?.id ? maxIdRow[0].id : 0) + 1;

    const payload = {
      id: nextId,
      nom: attachEtablissementTag(item.nom, item.etablissement_id),
      niveau: item.niveau,
      effectif: item.effectif,
      departement_id: item.departement_id,
    };
    const { data, error } = await supabase.from("classes").insert([payload]).select().single();
    if (error) throw error;
    return {
      ...data,
      etablissement_id: item.etablissement_id || 1,
      nom: cleanEtablissementTag(data.nom),
    };
  },

  async updateClasse(id: number, updates: { nom?: string; niveau?: string; effectif?: number; departement_id?: number; etablissement_id?: number | null }) {
    const supabase = createClient();
    let oldNom: string | null = null;
    if (updates.nom !== undefined) {
      const { data: existing } = await supabase.from("classes").select("nom").eq("id", id);
      if (existing && existing.length > 0) {
        oldNom = cleanEtablissementTag(existing[0].nom);
      }
    }
    const payload: any = { ...updates };
    if (updates.nom !== undefined) {
      payload.nom = attachEtablissementTag(updates.nom, updates.etablissement_id);
    }
    delete payload.etablissement_id;
    const { data, error } = await supabase
      .from("classes")
      .update(payload)
      .eq("id", id)
      .select();
    if (error) throw error;
    const updatedRow = data && data.length > 0 ? data[0] : { id, ...payload };
    const newNom = cleanEtablissementTag(updatedRow.nom || updates.nom || "");
    if (updates.nom !== undefined) {
      await supabase.from("groupes_tp").update({ classe_nom: newNom }).eq("classe_id", id);
      if (oldNom && oldNom !== newNom) {
        await supabase.from("groupes_tp").update({ classe_nom: newNom }).eq("classe_nom", oldNom);
        const { data: students } = await supabase.from("profiles").select("id, specialite").eq("role", "Etudiant");
        for (const s of students || []) {
          if (cleanEtablissementTag(s.specialite) === oldNom) {
            const etabId = extractEtablissementTag(s.specialite) || updates.etablissement_id;
            await supabase
              .from("profiles")
              .update({ specialite: attachEtablissementTag(newNom, etabId) })
              .eq("id", s.id);
          }
        }
      }
    }
    return {
      ...updatedRow,
      etablissement_id: updates.etablissement_id || extractEtablissementTag(updatedRow.nom) || 1,
      nom: newNom,
    };
  },

  async deleteClasse(id: number) {
    const supabase = createClient();
    const { data: existing } = await supabase.from("classes").select("nom").eq("id", id);
    const oldNom = existing && existing.length > 0 ? cleanEtablissementTag(existing[0].nom) : null;

    await supabase.from("groupes_tp").delete().eq("classe_id", id);
    if (oldNom) {
      await supabase.from("groupes_tp").delete().eq("classe_nom", oldNom);
      const { data: students } = await supabase.from("profiles").select("id, specialite").eq("role", "Etudiant");
      for (const s of students || []) {
        if (cleanEtablissementTag(s.specialite) === oldNom) {
          const etabId = extractEtablissementTag(s.specialite);
          await supabase
            .from("profiles")
            .update({ specialite: attachEtablissementTag("", etabId) })
            .eq("id", s.id);
        }
      }
    }

    const { error } = await supabase.from("classes").delete().eq("id", id);
    if (error) throw error;
  },

  // ===================== SALLES =====================
  async getSalles(etablissementId?: number | null) {
    const supabase = createClient();
    const { data, error } = await supabase.from("salles").select("*").order("numero");
    if (error) throw error;
    const all = (data || []).map((s: any) => ({
      ...s,
      etablissement_id: extractEtablissementTag(s.numero) || 1,
      numero: cleanEtablissementTag(s.numero),
    }));
    if (etablissementId) {
      return all.filter((s: any) => s.etablissement_id === etablissementId);
    }
    return all;
  },

  async createSalle(item: { numero: string; capacite: number; type: "COURS" | "TP"; etablissement_id?: number | null }) {
    const supabase = createClient();
    const payload = {
      numero: attachEtablissementTag(item.numero, item.etablissement_id),
      capacite: item.capacite,
      type: item.type,
    };
    const { data, error } = await supabase.from("salles").insert([payload]).select().single();
    if (error) throw error;
    return {
      ...data,
      etablissement_id: item.etablissement_id || 1,
      numero: cleanEtablissementTag(data.numero),
    };
  },

  async updateSalle(id: number, updates: { numero?: string; capacite?: number; type?: "COURS" | "TP"; etablissement_id?: number | null }) {
    const supabase = createClient();
    const payload: any = { ...updates };
    if (updates.numero !== undefined) {
      payload.numero = attachEtablissementTag(updates.numero, updates.etablissement_id);
    }
    delete payload.etablissement_id;
    const { data, error } = await supabase
      .from("salles")
      .update(payload)
      .eq("id", id)
      .select();
    if (error) throw error;
    const updatedRow = data && data.length > 0 ? data[0] : { id, ...payload };
    return {
      ...updatedRow,
      etablissement_id: updates.etablissement_id || extractEtablissementTag(updatedRow.numero) || 1,
      numero: cleanEtablissementTag(updatedRow.numero || updates.numero || ""),
    };
  },

  async deleteSalle(id: number) {
    const supabase = createClient();
    const { error } = await supabase.from("salles").delete().eq("id", id);
    if (error) throw error;
  },

  // ===================== MATIÈRES =====================
  async getMatieres() {
    const supabase = createClient();
    const { data, error } = await supabase.from("matieres").select("*").order("intitule");
    if (error) throw error;
    return data;
  },

  async createMatiere(item: { code: string; intitule: string }) {
    const supabase = createClient();
    const { data, error } = await supabase.from("matieres").insert([item]).select().single();
    if (error) throw error;
    return data;
  },

  // ===================== SÉANCES / EMPLOI DU TEMPS =====================
  async getSeances() {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("seances")
      .select("*, matieres(id, code, intitule), salles(id, numero, capacite, type), classes(id, nom, niveau, effectif), profiles(id, nom, prenom, email)")
      .order("heure_debut");
    if (error) throw error;
    return data;
  },

  async createSeance(item: {
    jour: string;
    heure_debut: string;
    heure_fin: string;
    type: string;
    color_variant?: string;
    matiere_id: number;
    salle_id?: number | null;
    classe_id?: number | null;
    enseignant_id?: string | null;
  }) {
    const supabase = createClient();
    const { data, error } = await supabase.from("seances").insert([item]).select().single();
    if (error) throw error;
    return data;
  },

  async updateSeance(
    id: number,
    updates: {
      jour?: string;
      heure_debut?: string;
      heure_fin?: string;
      type?: string;
      color_variant?: string;
      matiere_id?: number;
      salle_id?: number | null;
      classe_id?: number | null;
      enseignant_id?: string | null;
    }
  ) {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("seances")
      .update(updates)
      .eq("id", id)
      .select();
    if (error) throw error;
    return data && data.length > 0 ? data[0] : { id, ...updates };
  },

  async deleteSeance(id: number) {
    const supabase = createClient();
    const { error } = await supabase.from("seances").delete().eq("id", id);
    if (error) throw error;
  },

  async deleteSeancesByClasse(classeId: number) {
    const supabase = createClient();
    const { error } = await supabase.from("seances").delete().eq("classe_id", classeId);
    if (error) throw error;
  },

  async bulkCreateSeances(items: Array<{
    jour: string;
    heure_debut: string;
    heure_fin: string;
    type: string;
    color_variant?: string;
    matiere_id: number;
    salle_id?: number | null;
    classe_id?: number | null;
    enseignant_id?: string | null;
  }>) {
    if (items.length === 0) return [];
    const supabase = createClient();
    const { data, error } = await supabase.from("seances").insert(items).select();
    if (error) throw error;
    return data;
  },

  // ===================== ABSENCES =====================
  async getAbsences(etablissementId?: number | null) {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("absences")
      .select("*, seances(*, matieres(*), classes(id, nom)), profiles(*)")
      .order("date", { ascending: false });
    if (error) throw error;
    const all = (data || []).map((a: any) => {
      const profEtab = a.profiles?.specialite ? extractEtablissementTag(a.profiles.specialite) : null;
      const classEtab = a.seances?.classes?.nom ? extractEtablissementTag(a.seances.classes.nom) : null;
      const etabId = profEtab || classEtab || 1;
      return {
        ...a,
        etablissement_id: etabId,
        profiles: a.profiles
          ? {
              ...a.profiles,
              specialite: cleanEtablissementTag(a.profiles.specialite),
            }
          : null,
        seances: a.seances
          ? {
              ...a.seances,
              classes: a.seances.classes
                ? {
                    ...a.seances.classes,
                    nom: cleanEtablissementTag(a.seances.classes.nom),
                  }
                : null,
            }
          : null,
      };
    });
    if (etablissementId) {
      return all.filter((a: any) => a.etablissement_id === etablissementId);
    }
    return all;
  },

  async createAbsence(item: {
    date: string;
    motif: string;
    justifiee: boolean;
    etudiant_id: string;
    seance_id?: number;
  }) {
    const supabase = createClient();
    const { data, error } = await supabase.from("absences").insert([item]).select().single();
    if (error) throw error;
    return data;
  },

  async updateAbsence(id: number, updates: Partial<{ motif: string; justifiee: boolean }>) {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("absences")
      .update(updates)
      .eq("id", id)
      .select();
    if (error) throw error;
    return data && data.length > 0 ? data[0] : { id, ...updates };
  },

  async deleteAbsence(id: number) {
    const supabase = createClient();
    const { error } = await supabase.from("absences").delete().eq("id", id);
    if (error) throw error;
  },

  // ===================== VŒUX ENSEIGNANTS =====================
  async getVoeux(enseignantId?: string) {
    const supabase = createClient();
    let query = supabase
      .from("voeux")
      .select("*, voeux_matieres(*, matieres(*)), profiles(id, nom, prenom, email)");

    if (enseignantId) {
      query = query.eq("enseignant_id", enseignantId);
    }

    const { data, error } = await query.order("date_depot", { ascending: false });
    if (error) throw error;
    return data;
  },

  async submitVoeu(
    voeu: {
      enseignant_id: string;
      annee_universitaire: string;
      semestre: string;
      statut?: string;
    },
    matieres: Array<{
      matiere_id: number;
      priorite: number;
      type_seance: "COURS" | "TD" | "TP";
      volume_horaire: number;
    }>
  ) {
    const supabase = createClient();
    const { data: createdVoeu, error: voeuError } = await supabase
      .from("voeux")
      .insert([voeu])
      .select()
      .single();

    if (voeuError) throw voeuError;

    if (matieres.length > 0) {
      const matieresWithVoeuId = matieres.map((m) => ({
        ...m,
        voeu_id: createdVoeu.id,
      }));
      const { error: itemsError } = await supabase
        .from("voeux_matieres")
        .insert(matieresWithVoeuId);
      if (itemsError) throw itemsError;
    }

    return createdVoeu;
  },

  // ===================== GROUPES TP =====================
  async getGroupesTP(etablissementId?: number | null) {
    const supabase = createClient();
    const { data, error } = await supabase.from("groupes_tp").select("*").order("nom");
    if (error) {
      console.warn("Notice: Table 'groupes_tp' introuvable ou inaccessible dans Supabase:", error.message);
      return [];
    }
    const all = (data || []).map((g: any) => ({
      ...g,
      etablissement_id: extractEtablissementTag(g.nom) || 1,
      nom: cleanEtablissementTag(g.nom),
    }));
    if (etablissementId) {
      return all.filter((g: any) => g.etablissement_id === etablissementId);
    }
    return all;
  },

  async createGroupeTP(item: { nom: string; capacite: number; classe_nom?: string; classe_id?: number; etablissement_id?: number | null }) {
    const supabase = createClient();
    const payload = {
      nom: attachEtablissementTag(item.nom, item.etablissement_id),
      capacite: item.capacite,
      classe_nom: item.classe_nom,
      classe_id: item.classe_id,
    };
    const { data, error } = await supabase.from("groupes_tp").insert([payload]).select();
    if (error) throw error;
    if (!data || data.length === 0) {
      throw new Error("Impossible de créer le groupe TP dans Supabase.");
    }
    return {
      ...data[0],
      etablissement_id: item.etablissement_id || 1,
      nom: cleanEtablissementTag(data[0].nom),
    };
  },

  async updateGroupeTP(id: number, updates: { nom?: string; capacite?: number; classe_nom?: string; classe_id?: number; etablissement_id?: number | null }) {
    const supabase = createClient();
    const payload: any = { ...updates };
    if (updates.nom !== undefined) {
      payload.nom = attachEtablissementTag(updates.nom, updates.etablissement_id);
    }
    delete payload.etablissement_id;
    const { data, error } = await supabase
      .from("groupes_tp")
      .update(payload)
      .eq("id", id)
      .select();
    if (error) throw error;
    if (!data || data.length === 0) {
      throw new Error("Impossible de modifier le groupe TP.");
    }
    return {
      ...data[0],
      etablissement_id: updates.etablissement_id || extractEtablissementTag(data[0].nom) || 1,
      nom: cleanEtablissementTag(data[0].nom),
    };
  },

  async deleteGroupeTP(id: number) {
    const supabase = createClient();
    const { error } = await supabase.from("groupes_tp").delete().eq("id", id);
    if (error) throw error;
  },

  // ===================== CAMPAGNES D'INSCRIPTION =====================
  async getInscriptionsCampagnes(etablissementId?: number | null) {
    const supabase = createClient();
    const { data, error } = await supabase.from("inscriptions_campagnes").select("*").order("date_debut", { ascending: false });
    if (error) throw error;
    const all = (data || []).map((i: any) => ({
      ...i,
      etablissement_id: extractEtablissementTag(i.annee) || 1,
      annee: cleanEtablissementTag(i.annee),
    }));
    if (etablissementId) {
      return all.filter((i: any) => i.etablissement_id === etablissementId);
    }
    return all;
  },

  async createInscriptionCampagne(item: { annee: string; date_debut: string; date_fin: string; statut?: string; inscrits?: number; etablissement_id?: number | null }) {
    const supabase = createClient();
    const payload = {
      annee: attachEtablissementTag(item.annee, item.etablissement_id),
      date_debut: item.date_debut,
      date_fin: item.date_fin,
      statut: item.statut,
      inscrits: item.inscrits,
    };
    const { data, error } = await supabase.from("inscriptions_campagnes").insert([payload]).select().single();
    if (error) throw error;
    return {
      ...data,
      etablissement_id: item.etablissement_id || 1,
      annee: cleanEtablissementTag(data.annee),
    };
  },

  // ===================== NOTES =====================
  async getNotes(etablissementId?: number | null) {
    const supabase = createClient();
    const { data, error } = await supabase.from("notes").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    const all = (data || []).map((n: any) => ({
      ...n,
      etablissement_id: extractEtablissementTag(n.semestre) || 1,
      semestre: cleanEtablissementTag(n.semestre) || "S1",
    }));
    if (etablissementId) {
      return all.filter((n: any) => n.etablissement_id === etablissementId);
    }
    return all;
  },

  async createNote(item: {
    etudiant_id?: string;
    etudiant_nom?: string;
    matricule?: string;
    matiere: string;
    note: number;
    coefficient?: number;
    semestre?: string;
    etablissement_id?: number | null;
  }) {
    const supabase = createClient();
    const payload = {
      etudiant_id: item.etudiant_id,
      etudiant_nom: item.etudiant_nom,
      matricule: item.matricule,
      matiere: item.matiere,
      note: item.note,
      coefficient: item.coefficient,
      semestre: attachEtablissementTag(item.semestre || "S1", item.etablissement_id),
    };
    const { data, error } = await supabase.from("notes").insert([payload]).select().single();
    if (error) throw error;
    return {
      ...data,
      etablissement_id: item.etablissement_id || 1,
      semestre: cleanEtablissementTag(data.semestre) || "S1",
    };
  },

  async deleteNote(id: number) {
    const supabase = createClient();
    const { error } = await supabase.from("notes").delete().eq("id", id);
    if (error) throw error;
  },

  // ===================== OFFRES D'ENSEIGNEMENT =====================
  async getOffresEnseignement(departementId?: number) {
    const supabase = createClient();
    let query = supabase.from("offres_enseignement").select("*");
    if (departementId) {
      query = query.eq("departement_id", departementId);
    }
    const { data, error } = await query.order("created_at", { ascending: false });
    if (error) throw error;
    return data;
  },

  async createOffreEnseignement(item: {
    departement_id?: number;
    matiere: string;
    semestre: string;
    volume_cours: number;
    volume_td: number;
    volume_tp: number;
    places_ouvertes: number;
    places_assignees?: number;
    statut?: string;
  }) {
    const supabase = createClient();
    const { data, error } = await supabase.from("offres_enseignement").insert([item]).select().single();
    if (error) throw error;
    return data;
  },

  // ===================== VOEUX EMPLOI (ÉTUDIANTS / ENSEIGNANTS) =====================
  async getVoeuxEmploi(userId?: string) {
    const supabase = createClient();
    let query = supabase.from("voeux_emploi").select("*").order("created_at", { ascending: false });
    if (userId) {
      query = query.eq("user_id", userId);
    }
    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  async createVoeuEmploi(item: {
    user_id?: string;
    user_nom?: string;
    jour: string;
    heure_debut: string;
    heure_fin: string;
    disponible?: boolean;
  }) {
    const supabase = createClient();
    const { data, error } = await supabase.from("voeux_emploi").insert([item]).select().single();
    if (error) throw error;
    return data;
  },

  async deleteVoeuEmploi(id: number) {
    const supabase = createClient();
    const { error } = await supabase.from("voeux_emploi").delete().eq("id", id);
    if (error) throw error;
  },
};
