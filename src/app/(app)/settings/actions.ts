"use server";

import { type FormState } from "@/lib/form-state";
import { act, fields } from "@/server/action";
import { env } from "@/server/env";
import * as cadences from "@/server/modules/cadences";
import * as catalogue from "@/server/modules/catalogue";
import * as clinic from "@/server/modules/clinic";
import * as intake from "@/server/modules/intake";
import * as tokens from "@/server/modules/tokens";
import * as users from "@/server/modules/users";

type Prev = FormState;

export const saveClinicAction = async (_s: Prev, data: FormData) =>
  act((ctx) => clinic.updateClinic(ctx, fields(data)));
export const saveChairAction = async (id: string | null, _s: Prev, data: FormData) =>
  act((ctx) =>
    clinic.saveChair(ctx, id, {
      name: String(data.get("name") ?? ""),
      isActive: id ? data.get("isActive") : true,
    }),
  );
export const moveChairAction = async (id: string, direction: "up" | "down", _s: Prev, _d: FormData) =>
  act((ctx) => clinic.moveChair(ctx, id, direction));

export const inviteAction = async (_s: Prev, data: FormData) =>
  act((ctx) =>
    users.inviteUser(
      ctx,
      {
        email: String(data.get("email") ?? ""),
        name: String(data.get("name") ?? ""),
        roles: data.getAll("roles"),
      },
      env().APP_URL,
    ),
  );
export const revokeInvitationAction = async (id: string, _s: Prev, _d: FormData) =>
  act((ctx) => users.revokeInvitation(ctx, id));
export const rolesAction = async (id: string, _s: Prev, data: FormData) =>
  act((ctx) => users.setUserRoles(ctx, id, data.getAll("roles")));
export const userActiveAction = async (id: string, isActive: boolean, _s: Prev, _d: FormData) =>
  act((ctx) => users.setUserActive(ctx, id, isActive));

export const saveProcedureAction = async (id: string | null, _s: Prev, data: FormData) =>
  act((ctx) =>
    catalogue.saveProcedure(ctx, id, {
      isActive: false,
      hygienistAllowed: false,
      labRequired: false,
      ...fields<Parameters<typeof catalogue.saveProcedure>[2]>(data),
    }),
  );
export const createPriceListAction = async (_s: Prev, data: FormData) =>
  act((ctx) => catalogue.createPriceList(ctx, fields(data)));
export const setPriceAction = async (listId: string, _s: Prev, data: FormData) =>
  act((ctx) => catalogue.setPrice(ctx, listId, fields(data)));

export const saveCadenceAction = async (id: string, _s: Prev, data: FormData) =>
  act((ctx) => cadences.updateCadence(ctx, id, fields(data)));
export const addStepAction = async (id: string, _s: Prev, data: FormData) =>
  act((ctx) => cadences.addCadenceStep(ctx, id, fields(data)));
export const removeStepAction = async (id: string, _s: Prev, _d: FormData) =>
  act((ctx) => cadences.removeCadenceStep(ctx, id));

export const createIntakeAction = async (_s: Prev, data: FormData) =>
  act((ctx) => intake.createIntakeSource(ctx, fields(data)));
export const intakeActiveAction = async (id: string, isActive: boolean, _s: Prev, _d: FormData) =>
  act((ctx) => intake.setIntakeSourceActive(ctx, id, isActive));

export const createTokenAction = async (_s: Prev, data: FormData) =>
  act((ctx) =>
    tokens.createToken(ctx, {
      name: String(data.get("name") ?? ""),
      scopes: data.getAll("scopes") as never,
      expiresInDays: String(data.get("expiresInDays") ?? ""),
    }),
  );
export const revokeTokenAction = async (id: string, _s: Prev, _d: FormData) =>
  act((ctx) => tokens.revokeToken(ctx, id));
