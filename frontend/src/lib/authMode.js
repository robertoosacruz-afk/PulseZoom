import { createContext, useContext } from "react";

export const AuthModeContext = createContext("clerk");
export const useAuthMode = () => useContext(AuthModeContext);
