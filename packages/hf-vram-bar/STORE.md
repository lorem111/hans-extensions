# HF VRAM & llama.cpp Bar — Local LLM Memory Calculator for Hugging Face

## Store listing title
HF VRAM & llama.cpp Bar — Local LLM Memory Calculator for Hugging Face

## Summary (≤132 chars)
See exact VRAM for IQ4_XS–FP16 + KV cache on any Hugging Face model, GPU fit badges and a 1-click llama-server command.

## Full description
Stop guessing whether a model fits your GPU.

HF VRAM Bar adds a sleek, collapsible obsidian bar to the top of every Hugging Face model card and tells you — instantly — how much memory the model needs to run locally with llama.cpp.

WHAT IT SHOWS
• Exact VRAM for IQ4_XS, Q4_K_M, Q6_K, Q8_0 and FP16 — weights + KV cache + 1.2 GB CUDA overhead
• Context presets: 8k / 32k / 64k / 128k
• KV cache toggle: FP16 vs Q8_0 (halves KV memory)
• GPU fit badges: 16 GB, 24 GB (3090/4090), 32 GB (5090), 48 GB (2×3090), 64 GB and 128 GB Apple Silicon Macs
• "Min GPU" column — the smallest setup each quant fits on
• 1-click copy of a ready-to-run llama-server command (uses -hf repo:QUANT on GGUF repos)
• MoE awareness — detects active parameters (e.g. 35B-A3B) and suggests --n-cpu-moe offloading
• Dots mark which quant files actually exist in the current repo

SMART DETECTION
• Total parameters from the repo's safetensors / GGUF metadata, falling back to the model name, title or "Model size" badge
• Real attention shape (layers, KV heads, head dim, MLA, sliding-window and hybrid linear-attention layers) read from config.json — including the base model's config for GGUF repos
• Inline manual override for parameters, remembered per repo

STANDALONE CALCULATOR
Click the toolbar icon anywhere for a quick VRAM calculator: type a model name like "Llama-3.3-70B" or "Qwen3-30B-A3B", pick context and KV type, get fit badges and a command.

Need tensor-split planning across multiple GPUs? Use the Full Multi-GPU Calculator at hans.ee/tools/vram.

## Privacy
• No analytics, no tracking, no accounts, no remote code.
• The only network requests are same-origin reads on huggingface.co (the public model API and the repo's config.json) made from the page you are already viewing, to detect model size and architecture.
• Preferences (context, KV type, selected quant, per-repo overrides) are stored locally with the browser storage API and never leave your device.
• Permissions: "storage" only; content script runs only on https://huggingface.co/*.

## Keywords
VRAM calculator, Hugging Face, llama.cpp, llama-server, GGUF, quantization, Q4_K_M, IQ4_XS, Q8_0, KV cache, local LLM, GPU memory, RTX 4090, RTX 5090, RTX 3090, Apple Silicon, MoE, Ollama, LM Studio, LocalLLaMA
