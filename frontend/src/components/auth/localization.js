import { ptBR } from "@clerk/localizations";

const protectCheck = {
  title: "Verificando sua conexão",
  subtitle: "Aguarde um instante enquanto confirmamos que é você.",
  loading: "Verificando…",
  retryButton: "Tentar novamente",
};

// pt-BR from Clerk plus the strings it leaves untranslated on our sign-in/sign-up screens
export const localization = {
  ...ptBR,
  formFieldInputPlaceholder__signUpPassword: "Crie uma senha (mínimo 15 caracteres)",
  formFieldInputPlaceholder__password: "Digite sua senha",
  signIn: { ...ptBR.signIn, protectCheck },
  signUp: { ...ptBR.signUp, protectCheck },
  unstable__errors: {
    ...ptBR.unstable__errors,
    form_password_compromised__sign_in: "Esta senha apareceu em um vazamento de dados. Use “Esqueci a senha” para criar uma nova.",
    form_password_matches_identifier: "A senha não pode ser igual ao seu e-mail.",
  },
};
