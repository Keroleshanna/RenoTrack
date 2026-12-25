/** Test accounts. They exist only in the database a run creates for itself. */
export interface Account {
  readonly email: string;
  readonly password: string;
  readonly name: string;
}

export const PORT = 5085;

export const ADMIN: Account = {
  email: 'admin@example.test',
  password: 'E2e-Admin-Only-1!',
  name: 'Anna Verwaltung',
};

export const INSPECTOR: Account = {
  email: 'bau@example.test',
  password: 'E2e-Inspector-1!',
  name: 'Ben Bauleitung',
};
