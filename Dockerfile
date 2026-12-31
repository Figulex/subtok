# The homelab version of Subtok.
FROM debian:trixie-slim AS whisper
RUN apt-get update && apt-get install -y --no-install-recommends build-essential cmake git ca-certificates python3-pip
RUN git clone --depth 1 --branch v1.9.0 https://github.com/ggml-org/whisper.cpp /w
# AVX2 is in nearly every processor since 2013. "Native" would only work on the machine that built it.
RUN cmake -S /w -B /b -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON -DWHISPER_BUILD_TESTS=OFF && cmake --build /b -j"$(nproc)" --target whisper-cli
RUN pip download --no-deps --only-binary=:all: --python-version 3.12 --platform manylinux_2_28_x86_64 --platform manylinux_2_27_x86_64 -d /o onnxruntime==1.24.4 && cd /o && python3 -m zipfile -e *.whl x && mkdir -p /engine/onnx /engine/whisper && cp x/onnxruntime/capi/libonnxruntime.so.* /engine/onnx/libonnxruntime.so && cp /b/bin/whisper-cli /engine/whisper/

FROM rust:1-trixie AS subtok
WORKDIR /s
COPY Cargo.toml Cargo.lock build.rs* ./
COPY src src
COPY ui ui
COPY res res
RUN cargo build --release --locked

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium ffmpeg ca-certificates libgomp1 && rm -rf /var/lib/apt/lists/* && useradd -m -u 1000 subtok && mkdir -p /data/videos && chown -R subtok /data
COPY --from=whisper /engine /opt/subtok/engine
COPY --from=subtok /s/target/release/subtok /usr/local/bin/subtok
COPY docker-start.sh /usr/local/bin/docker-start.sh
RUN mkdir -p /opt/subtok/engine/ffmpeg && ln -s /usr/bin/ffmpeg /opt/subtok/engine/ffmpeg/ffmpeg && chmod +x /usr/local/bin/docker-start.sh
USER subtok
ENV SUBTOK_WEB=1 SUBTOK_DATA=/data SUBTOK_VIDEOS=/data/videos SUBTOK_CHROME=chromium
VOLUME /data
EXPOSE 47831
ENTRYPOINT ["docker-start.sh"]
