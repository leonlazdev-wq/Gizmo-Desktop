#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "${OSTYPE:-}" != linux* ]]; then
  echo "This installer currently builds the Vulkan speech runtime on Linux." >&2
  exit 1
fi

for tool in git cmake c++ curl sha256sum glslc; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "Missing $tool. On Fedora install the build tools with:" >&2
    echo "  sudo dnf install -y git cmake gcc gcc-c++ vulkan-loader-devel glslc" >&2
    exit 1
  fi
done
for compiler in /usr/bin/gcc /usr/bin/g++; do
  if [[ ! -x "$compiler" ]]; then
    echo "Missing $compiler. On Fedora install the C/C++ toolchain with:" >&2
    echo "  sudo dnf install -y gcc gcc-c++" >&2
    exit 1
  fi
done

speech_dir="$HOME/.gizmo-desktop/speech"
source_dir="$speech_dir/whisper.cpp"
model_dir="$speech_dir/models"
model_path="$model_dir/ggml-large-v3-turbo-q5_0.bin"
whisper_commit="c331e9ca30b539cb5104150cabd654b6d6cd011c"
model_commit="0b364b566045a405be7225ee1e415a073e04da77"
model_sha256="394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2"
model_url="https://huggingface.co/ggerganov/whisper.cpp/resolve/${model_commit}/ggml-large-v3-turbo-q5_0.bin?download=true"

mkdir -p "$speech_dir" "$model_dir"
chmod 700 "$HOME/.gizmo-desktop" "$speech_dir" "$model_dir"

if [[ -f "$model_path" ]] && echo "$model_sha256  $model_path" | sha256sum --check --status; then
  echo "==> Multilingual Whisper model is already installed and verified"
else
  temp_model=$(mktemp "$model_dir/.whisper-model.XXXXXX")
  trap 'if [[ -n "${temp_model:-}" && -f "$temp_model" ]]; then echo "Incomplete model download left at $temp_model" >&2; fi' EXIT
  echo "==> Downloading Whisper Large-v3 Turbo multilingual Q5 model (574 MB) from Hugging Face"
  curl --fail --location --retry 3 --progress-bar --output "$temp_model" "$model_url"
  echo "$model_sha256  $temp_model" | sha256sum --check
  chmod 600 "$temp_model"
  mv "$temp_model" "$model_path"
  temp_model=""
fi

if [[ ! -d "$source_dir/.git" ]]; then
  echo "==> Fetching whisper.cpp GPU runtime source"
  git clone --no-checkout https://github.com/ggml-org/whisper.cpp.git "$source_dir"
fi
git -C "$source_dir" fetch --depth 1 origin "$whisper_commit"
git -C "$source_dir" checkout --detach FETCH_HEAD

echo "==> Building whisper.cpp with Vulkan GPU support"
env CC=/usr/bin/gcc CXX=/usr/bin/g++ cmake -S "$source_dir" -B "$source_dir/build-vulkan-gcc" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_C_COMPILER=/usr/bin/gcc \
  -DCMAKE_CXX_COMPILER=/usr/bin/g++ \
  -DGGML_VULKAN=ON \
  -DGGML_NATIVE=OFF \
  -DWHISPER_BUILD_SERVER=ON \
  -DWHISPER_BUILD_EXAMPLES=ON \
  -DWHISPER_BUILD_TESTS=OFF
env CC=/usr/bin/gcc CXX=/usr/bin/g++ cmake --build "$source_dir/build-vulkan-gcc" --target whisper-server --parallel 2

binary="$source_dir/build-vulkan-gcc/bin/whisper-server"
if [[ ! -x "$binary" ]]; then
  echo "Build finished without the whisper-server executable at $binary" >&2
  exit 1
fi

echo "==> Checking local GPU runtime"
"$binary" --help >/dev/null 2>&1
echo "==> Skydive local speech is ready"
echo "  Model: $model_path"
echo "  Runtime: $binary"
echo "  Multilingual recognition: language auto-detection per phrase"
echo "  GPU: Vulkan (the server uses Vulkan when a compatible device is available)"
