# A clean Ubuntu 24.04 with systemd for rehearsal-linux.sh. Only CI uses it: nothing is deployed from it.
#
# The rehearsal needs port 443 for itself, and GitHub's machines keep a process of their own on it. In a
# container the rehearsed server has its own network, and nothing belonging to the machine is touched.
FROM ubuntu:24.04

# What a real server has before section 11 of the runbook begins, and this small image leaves out.
RUN apt-get update -q \
  && DEBIAN_FRONTEND=noninteractive apt-get install -yq --no-install-recommends \
    systemd systemd-sysv dbus ca-certificates curl openssl iproute2 iptables procps \
  && rm -rf /var/lib/apt/lists/*

# The image forbids packages to start their services. A real server does not.
RUN rm -f /usr/sbin/policy-rc.d

STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
