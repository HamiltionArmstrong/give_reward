import { useCallback, useEffect, useRef, useState } from "react";
import { createFhevmInstance } from "./internal";

export function useFhevm({ provider, chainId, enabled = true, initialMockChains }) {
  const [instance, setInstance] = useState();
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState();
  const [isRunning, setIsRunning] = useState(enabled);
  const [providerChanged, setProviderChanged] = useState(0);
  const abortControllerRef = useRef(null);
  const providerRef = useRef(provider);
  const chainIdRef = useRef(chainId);
  const mockChainsRef = useRef(initialMockChains);

  const refresh = useCallback(() => {
    if (abortControllerRef.current) {
      providerRef.current = undefined;
      chainIdRef.current = undefined;
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    providerRef.current = provider;
    chainIdRef.current = chainId;
    setInstance(undefined);
    setError(undefined);
    setStatus("idle");
    if (provider !== undefined) setProviderChanged((prev) => prev + 1);
  }, [provider, chainId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    setIsRunning(enabled);
  }, [enabled]);

  useEffect(() => {
    if (isRunning === false) {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      setInstance(undefined);
      setError(undefined);
      setStatus("idle");
      return;
    }
    if (isRunning === true) {
      if (providerRef.current === undefined) {
        setInstance(undefined);
        setError(undefined);
        setStatus("idle");
        return;
      }
      if (!abortControllerRef.current) {
        abortControllerRef.current = new AbortController();
      }
      setStatus("loading");
      setError(undefined);
      const thisSignal = abortControllerRef.current.signal;
      const thisProvider = providerRef.current;
      const thisRpcUrlsByChainId = mockChainsRef.current;
      createFhevmInstance({
        signal: thisSignal,
        provider: thisProvider,
        mockChains: thisRpcUrlsByChainId,
        onStatusChange: (s) => console.log(`[useFhevm] status: ${s}`),
      })
        .then((i) => {
          if (thisSignal.aborted) return;
          setInstance(i);
          setError(undefined);
          setStatus("ready");
        })
        .catch((e) => {
          if (thisSignal.aborted) return;
          setInstance(undefined);
          setError(e);
          setStatus("error");
        });
    }
  }, [isRunning, providerChanged]);

  return { instance, refresh, error, status };
}


